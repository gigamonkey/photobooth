// End-to-end smoke test that bypasses Google OAuth.
// Spawns the server with a sneaky middleware that injects a test session,
// then exercises sign-in flow, name set, photo upload, list, delete, admin.
//
// Run:  npx tsx scripts/smoke-test.ts

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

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
import "./src/db.js";
import { upsertUser, setAdmin } from "./src/db.js";
import { installAuth } from "./src/auth.js";
import { authRouter } from "./src/routes/auth.js";
import { pagesRouter } from "./src/routes/pages.js";
import { profileRouter } from "./src/routes/profile.js";
import { photoRouter } from "./src/routes/photo.js";
import { adminRouter } from "./src/routes/admin.js";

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
  const user = upsertUser(id, email);
  if (admin) setAdmin(user.id, true);
  req.login({ ...user, is_admin: admin ? 1 : 0 } as any, (err) => {
    if (err) return res.status(500).send(String(err));
    res.json({ ok: true, id, email, admin });
  });
});

app.use("/auth", authRouter);
app.use("/admin", adminRouter);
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

async function asUser(id: string, email: string, admin = false) {
  const jar: string[] = [];
  const fetchAs = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (jar.length) headers.set("Cookie", jar.join("; "));
    const r = await fetch(url, { ...init, headers, redirect: "manual" });
    const sc = r.headers.getSetCookie?.() ?? [];
    for (const c of sc) jar.push(c.split(";")[0]);
    return r;
  };
  const login = await fetchAs(
    `${BASE}/test-login?id=${id}&email=${encodeURIComponent(email)}${admin ? "&admin=1" : ""}`
  );
  if (!login.ok) throw new Error(`login failed: ${login.status}`);
  return fetchAs;
}

async function run() {
  await waitForUp();

  // ── User A: full flow ───────────────────────────────────────────
  const aFetch = await asUser("100000000000000000001", "alice@example.com");

  // Home page should show name form (no preferred_name yet)
  let r = await aFetch(`${BASE}/`);
  let body = await r.text();
  check("alice: home renders name form", body.includes("preferred_name"));

  // Set name
  r = await aFetch(`${BASE}/profile`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "preferred_name=Alice%20Test",
  });
  body = await r.text();
  check(
    "alice: profile POST returns camera section",
    r.status === 200 && body.includes("Hi, Alice Test!")
  );

  // Home page should now show camera UI
  r = await aFetch(`${BASE}/`);
  body = await r.text();
  check("alice: home renders camera", body.includes("Take photo"));

  // Upload a fake jpeg
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(0), 0xff, 0xd9]);
  const fd = new FormData();
  fd.append("photo", new Blob([fakeJpeg], { type: "image/jpeg" }), "test.jpg");
  r = await aFetch(`${BASE}/photo`, { method: "POST", body: fd });
  body = await r.text();
  check(
    "alice: photo POST returns thumb",
    r.status === 200 && body.includes('class="photo-thumb"')
  );

  // Extract photo id from thumb HTML
  const idMatch = body.match(/id="photo-(\d+)"/);
  if (!idMatch) {
    check("alice: extract photo id", false);
    return;
  }
  const photoId = idMatch[1];
  const filenameMatch = body.match(/src="\/photos\/([^"]+)"/);
  const filename = filenameMatch![1];

  // Fetch the photo back
  r = await aFetch(`${BASE}/photos/${filename}`);
  check(
    "alice: can fetch own photo",
    r.status === 200 && r.headers.get("content-type")?.includes("image")
  );

  // ── Edit page + crop POST ───────────────────────────────────────
  r = await aFetch(`${BASE}/photos/${photoId}/edit`);
  body = await r.text();
  check(
    "alice: can open edit page",
    r.status === 200 && body.includes('id="crop-stage"') && body.includes(filename)
  );

  // POST a fake "cropped" jpeg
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
  const expectedCropped = filename.replace(/\.jpg$/, "-cropped.jpg");
  check(
    "alice: crop POST writes cropped file",
    r.status === 200 && (await r.text()) === expectedCropped
  );

  // The cropped file must be reachable via the photo URL
  r = await aFetch(`${BASE}/photos/${expectedCropped}`);
  check("alice: cropped photo URL serves the file", r.status === 200);

  // Home gallery now uses cropped filename in the thumb src
  r = await aFetch(`${BASE}/`);
  body = await r.text();
  check(
    "alice: gallery thumb shows cropped src",
    body.includes(`/photos/${expectedCropped}`)
  );

  // ── User B: cannot edit/crop alice's photo ──────────────────────
  const bFetch = await asUser("100000000000000000002", "bob@example.com");
  r = await bFetch(`${BASE}/photos/${filename}`);
  check("bob: cannot fetch alice's photo (404)", r.status === 404);

  r = await bFetch(`${BASE}/photos/${photoId}/edit`);
  check("bob: cannot open alice's edit page (404)", r.status === 404);

  const bCropFd = new FormData();
  bCropFd.append(
    "photo",
    new Blob([fakeJpeg], { type: "image/jpeg" }),
    "cropped.jpg"
  );
  r = await bFetch(`${BASE}/photos/${photoId}/crop`, {
    method: "POST",
    body: bCropFd,
  });
  check("bob: cannot crop alice's photo (404)", r.status === 404);

  r = await bFetch(`${BASE}/photos/${photoId}`, { method: "DELETE" });
  check("bob: cannot delete alice's photo (404)", r.status === 404);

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

  // ── Non-admin can't access /admin ───────────────────────────────
  r = await aFetch(`${BASE}/admin`);
  check("alice: /admin returns 404", r.status === 404);
  r = await aFetch(`${BASE}/admin/download`);
  check("alice: /admin/download returns 404", r.status === 404);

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

  r = await aFetch(`${BASE}/photos/${expectedCropped}`);
  check(
    "alice: cropped file removed when original deleted",
    r.status === 404
  );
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
