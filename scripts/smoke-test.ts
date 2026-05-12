// End-to-end smoke test that bypasses Google OAuth.
// Spawns the server with a sneaky middleware that injects a test session,
// then exercises sign-in flow, name set, photo upload, list, delete, admin.
//
// Run:  npx tsx scripts/smoke-test.ts

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// Extract a single named file from a zip buffer that may use streamed
// entries (data descriptors). Supports stored (method 0) and deflate
// (method 8). Returns null if not found.
function extractZipEntry(zipBuf: Buffer, name: string): Buffer | null {
  const target = Buffer.from(name);
  for (let i = 0; i + 30 < zipBuf.length; i++) {
    if (zipBuf.readUInt32LE(i) !== 0x04034b50) continue;
    const flag = zipBuf.readUInt16LE(i + 6);
    const method = zipBuf.readUInt16LE(i + 8);
    let compSize = zipBuf.readUInt32LE(i + 18);
    const nameLen = zipBuf.readUInt16LE(i + 26);
    const extraLen = zipBuf.readUInt16LE(i + 28);
    const filename = zipBuf.subarray(i + 30, i + 30 + nameLen);
    if (!filename.equals(target)) continue;
    const dataStart = i + 30 + nameLen + extraLen;
    if (flag & 0x08) {
      // Streamed: scan forward for the data descriptor signature 0x08074b50.
      for (let j = dataStart; j + 16 <= zipBuf.length; j++) {
        if (zipBuf.readUInt32LE(j) === 0x08074b50) {
          compSize = zipBuf.readUInt32LE(j + 8);
          break;
        }
      }
    }
    const data = zipBuf.subarray(dataStart, dataStart + compSize);
    if (method === 0) return data;
    if (method === 8) return zlib.inflateRawSync(data);
    return null;
  }
  return null;
}

const PORT = 4321;
const BASE = `http://localhost:${PORT}`;
const DATA_DIR = path.resolve("./data-smoke");

// Reset
fs.rmSync(DATA_DIR, { recursive: true, force: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

// Patch the server to add a test-login route. We do this by writing a
// temporary entrypoint that imports the real server modules but adds the route.
const patchedEntry = path.resolve("./.smoke-server.ts");
fs.writeFileSync(
  patchedEntry,
  `
import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { config } from "./src/config.js";
import { db } from "./src/db.js";
import { installAuth } from "./src/auth.js";
import { authRouter } from "./src/routes/auth.js";
import { pagesRouter } from "./src/routes/pages.js";
import { profileRouter } from "./src/routes/profile.js";
import { photoRouter } from "./src/routes/photo.js";
import { adminRouter } from "./src/routes/admin.js";
import { debugRouter } from "./src/routes/debug.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(config.photosDir, { recursive: true });

const app = express();
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "src/views"));
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, "public")));
installAuth(app);

// Test-only: log in by id+email by hitting /test-login?id=...&email=...&admin=1
app.get("/test-login", (req, res) => {
  const id = String(req.query.id);
  const email = String(req.query.email);
  const admin = req.query.admin === "1";
  const googleName = req.query.name ? String(req.query.name) : null;
  const user = db.upsertUser({ id, email, google_name: googleName });
  if (admin) db.setAdmin({ id: user.id, is_admin: 1 });
  req.login({ ...user, is_admin: admin ? 1 : 0 } as any, (err) => {
    if (err) return res.status(500).send(String(err));
    res.json({ ok: true, id, email, admin });
  });
});

app.use("/auth", authRouter);
app.use("/admin", adminRouter);
app.use("/", debugRouter);
app.use("/", profileRouter);
app.use("/", photoRouter);
app.use("/", pagesRouter);

app.listen(${PORT}, () => console.log("smoke server up on ${PORT}"));
`
);

const child = spawn("npx", ["tsx", patchedEntry], {
  env: {
    ...process.env,
    DATA_DIR,
    PORT: String(PORT),
    PUBLIC_URL: BASE,
    SESSION_SECRET: "smoke-test-secret",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    ADMIN_PASSWORD: "test-admin-secret",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

child.stdout.on("data", (d) => process.stdout.write("[srv] " + d));
child.stderr.on("data", (d) => process.stderr.write("[srv] " + d));

async function waitForUp() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${BASE}/`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("server did not come up");
}

function check(label: string, cond: boolean, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}: ${label}${extra ? "  " + extra : ""}`);
  if (!cond) failed++;
  else passed++;
}

let passed = 0;
let failed = 0;

async function asUser(
  id: string,
  email: string,
  admin = false,
  googleName?: string
) {
  const jar: string[] = [];
  const fetchAs = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (jar.length) headers.set("Cookie", jar.join("; "));
    const r = await fetch(url, { ...init, headers, redirect: "manual" });
    const sc = r.headers.getSetCookie?.() ?? [];
    for (const c of sc) jar.push(c.split(";")[0]);
    return r;
  };
  let loginUrl =
    `${BASE}/test-login?id=${id}&email=${encodeURIComponent(email)}`;
  if (admin) loginUrl += "&admin=1";
  if (googleName) loginUrl += `&name=${encodeURIComponent(googleName)}`;
  const login = await fetchAs(loginUrl);
  if (!login.ok) throw new Error(`login failed: ${login.status}`);
  return fetchAs;
}

async function run() {
  await waitForUp();

  // ── User A: full flow ───────────────────────────────────────────
  const aFetch = await asUser(
    "100000000000000000001",
    "alice@example.com",
    false,
    "Alice From Google"
  );

  // Home page should show name form (no preferred_name yet)
  let r = await aFetch(`${BASE}/`);
  let body = await r.text();
  check("alice: home renders name form", body.includes("preferred_name"));
  check(
    "alice: name form is prefilled with google_name",
    body.includes('value="Alice From Google"')
  );

  // Set name
  r = await aFetch(`${BASE}/profile`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "preferred_name=Alice%20Test",
  });
  body = await r.text();
  check(
    "alice: profile POST returns camera section",
    r.status === 200 && body.includes("Alice Test")
  );

  // Home page should now show the capture section (carousel/camera UI)
  r = await aFetch(`${BASE}/`);
  body = await r.text();
  check(
    "alice: home renders capture section",
    body.includes('id="capture-section"') &&
      body.includes('id="initial-photos"')
  );

  // Upload a fake jpeg
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0), 0xff, 0xd9]);
  const fd = new FormData();
  fd.append("photo", new Blob([fakeJpeg], { type: "image/jpeg" }), "test.jpg");
  r = await aFetch(`${BASE}/photo`, { method: "POST", body: fd });
  let photo1: { id: number; filename: string } = { id: 0, filename: "" };
  if (r.ok) photo1 = await r.json();
  check(
    "alice: photo POST returns JSON photo record",
    r.status === 200 && typeof photo1.id === "number" && typeof photo1.filename === "string"
  );
  const photoId = String(photo1.id);
  const filename = photo1.filename;

  // Fetch the photo back
  r = await aFetch(`${BASE}/photos/${filename}`);
  check(
    "alice: can fetch own photo",
    r.status === 200 && r.headers.get("content-type")?.includes("image")
  );

  // After uploading, the photo's filename should be in initial-photos JSON.
  r = await aFetch(`${BASE}/`);
  body = await r.text();
  check(
    "alice: home embeds uploaded photo in initial-photos",
    body.includes(filename)
  );

  // Upload a second photo so we can test current-photo switching
  const fd2 = new FormData();
  fd2.append("photo", new Blob([fakeJpeg], { type: "image/jpeg" }), "test2.jpg");
  r = await aFetch(`${BASE}/photo`, { method: "POST", body: fd2 });
  const photo2: { id: number; filename: string } = await r.json();
  const photoId2 = String(photo2.id);

  // ── Current photo: set, switch, unset ───────────────────────────
  r = await aFetch(`${BASE}/photos/${photoId}/current`, { method: "POST" });
  let curResp: { current_photo_id: number | null } = { current_photo_id: null };
  if (r.ok) curResp = await r.json();
  check(
    "alice: setting current returns JSON current_photo_id",
    r.status === 200 && curResp.current_photo_id === photo1.id
  );

  // Switch current to photo 2
  r = await aFetch(`${BASE}/photos/${photoId2}/current`, { method: "POST" });
  curResp = await r.json();
  check(
    "alice: switching current updates current_photo_id",
    curResp.current_photo_id === photo2.id
  );

  // Toggle photo 2 off
  r = await aFetch(`${BASE}/photos/${photoId2}/current`, { method: "POST" });
  curResp = await r.json();
  check(
    "alice: toggling off clears current",
    curResp.current_photo_id === null
  );

  // Re-set photo 1 as current so the admin download manifest has is_current=true
  await aFetch(`${BASE}/photos/${photoId}/current`, { method: "POST" });

  // ── Removed endpoints (edit page, crop POST) should 404 ─────────
  r = await aFetch(`${BASE}/photos/${photoId}/edit`);
  check("edit page is gone (404)", r.status === 404);
  const cropFd = new FormData();
  cropFd.append(
    "photo",
    new Blob([fakeJpeg], { type: "image/jpeg" }),
    "cropped.jpg"
  );
  r = await aFetch(`${BASE}/photos/${photoId}/crop`, {
    method: "POST",
    body: cropFd,
  });
  check("crop POST is gone (404)", r.status === 404);

  // ── User B: cannot fetch alice's photo ──────────────────────────
  const bFetch = await asUser("100000000000000000002", "bob@example.com");
  r = await bFetch(`${BASE}/photos/${filename}`);
  check("bob: cannot fetch alice's photo (404)", r.status === 404);

  r = await bFetch(`${BASE}/photos/${photoId}`, { method: "DELETE" });
  check("bob: cannot delete alice's photo (404)", r.status === 404);

  r = await bFetch(`${BASE}/photos/${photoId}/current`, { method: "POST" });
  check("bob: cannot set alice's photo as current (404)", r.status === 404);

  // ── Admin: can fetch + see in list ──────────────────────────────
  const adminFetch = await asUser(
    "100000000000000000099",
    "admin@example.com",
    true
  );
  r = await adminFetch(`${BASE}/photos/${filename}`);
  check("admin: can fetch any photo", r.status === 200);

  r = await adminFetch(`${BASE}/admin`);
  body = await r.text();
  check(
    "admin: page lists all users",
    body.includes("alice@example.com") && body.includes("bob@example.com")
  );
  check(
    "admin: user names/emails link to per-user pages",
    body.includes('href="/admin/users/100000000000000000001"')
  );

  // Admin can view alice's per-user carousel page
  r = await adminFetch(`${BASE}/admin/users/100000000000000000001`);
  body = await r.text();
  check(
    "admin: per-user page renders carousel",
    r.status === 200 &&
      body.includes('id="carousel-image"') &&
      body.includes(filename)
  );

  // Non-admin can't see per-user page
  r = await bFetch(`${BASE}/admin/users/100000000000000000001`);
  check("bob: per-user admin page 404 for non-admin", r.status === 404);

  // ── Debug logging ───────────────────────────────────────────────
  r = await aFetch(`${BASE}/debug`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userAgent: "smoke-test", innerWidth: 375 }),
  });
  check("debug POST returns 204", r.status === 204);

  // Anonymous (no session) can also log
  r = await fetch(`${BASE}/debug`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ anon: true }),
  });
  check("debug POST works without session", r.status === 204);

  // Non-admin can't see /admin/debug
  r = await bFetch(`${BASE}/admin/debug`);
  check("bob: /admin/debug 404 for non-admin", r.status === 404);

  // Admin can view logs and sees what was just inserted
  r = await adminFetch(`${BASE}/admin/debug`);
  body = await r.text();
  check(
    "admin: /admin/debug renders entries",
    r.status === 200 &&
      body.includes("smoke-test") &&
      body.includes("anon") &&
      body.includes("true")
  );

  r = await adminFetch(`${BASE}/admin/download`);
  check(
    "admin: download returns zip",
    r.status === 200 &&
      r.headers.get("content-type") === "application/zip"
  );
  const zipBuf = Buffer.from(await r.arrayBuffer());
  check(
    "admin: zip starts with PK signature",
    zipBuf[0] === 0x50 && zipBuf[1] === 0x4b
  );
  check("admin: zip is non-trivial size", zipBuf.length > 200);

  const manifestBuf = extractZipEntry(zipBuf, "manifest.csv");
  const manifest = manifestBuf?.toString() ?? "";
  check("admin: zip contains manifest.csv", manifestBuf !== null);
  check(
    "admin: manifest header has is_current column",
    manifest.split("\n")[0].includes("is_current")
  );
  check(
    "admin: manifest marks alice's current photo",
    manifest.includes(",true,")
  );

  // ── Non-admin /admin shows the password-claim form ──────────────
  r = await aFetch(`${BASE}/admin`);
  body = await r.text();
  check(
    "alice: /admin shows password claim form when not admin",
    r.status === 200 && body.includes('name="password"')
  );
  r = await aFetch(`${BASE}/admin/download`);
  check("alice: /admin/download still 404 for non-admin", r.status === 404);

  // Wrong password rejected
  r = await aFetch(`${BASE}/admin/claim`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "password=wrong",
  });
  check("alice: wrong admin password rejected (401)", r.status === 401);

  // Correct password promotes Alice to admin
  r = await aFetch(`${BASE}/admin/claim`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "password=test-admin-secret",
  });
  check(
    "alice: correct admin password promotes (302 redirect)",
    r.status === 302
  );

  // Now /admin renders the actual admin page for Alice
  r = await aFetch(`${BASE}/admin`);
  body = await r.text();
  check(
    "alice: sees admin page after promotion",
    r.status === 200 && body.includes("Download all")
  );

  // ── QR ──────────────────────────────────────────────────────────
  r = await fetch(`${BASE}/qr`);
  body = await r.text();
  check(
    "qr: renders SVG",
    r.status === 200 && body.includes("<svg") && body.includes(BASE)
  );

  // ── Alice deletes her own photo ─────────────────────────────────
  r = await aFetch(`${BASE}/photos/${photoId}`, { method: "DELETE" });
  check("alice: can delete own photo", r.status === 200);

  r = await aFetch(`${BASE}/photos/${filename}`);
  check("alice: deleted photo 404s", r.status === 404);
}

run()
  .catch((e) => {
    console.error(e);
    failed++;
  })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed.`);
    child.kill();
    fs.rmSync(patchedEntry, { force: true });
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    process.exit(failed === 0 ? 0 : 1);
  });
