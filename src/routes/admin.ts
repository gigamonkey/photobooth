import express from "express";
import archiver from "archiver";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { requireAdmin } from "../auth.js";
import { db } from "../db.js";
import { config } from "../config.js";

export const adminRouter = express.Router();

function sanitizeFilenameSegment(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40) || "user";
}

function csvEscape(value: string | null | undefined): string {
  const s = value ?? "";
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function passwordsMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function renderAdminIndex(res: express.Response) {
  const users = db.listAllUsersWithPhotoCounts().map((u) => ({
    ...u,
    photos: db.listPhotosByUser({ user_id: u.id }),
  }));
  const totalPhotos = users.reduce((sum, u) => sum + u.photo_count, 0);
  res.render("admin/index", { users, totalPhotos });
}

adminRouter.get("/", (req, res) => {
  // Hide /admin from anonymous visitors entirely.
  if (!req.isAuthenticated()) return res.status(404).send("not found");
  const user = req.user!;
  if (user.is_admin === 1) return renderAdminIndex(res);
  // Signed in but not admin: offer the bootstrap claim form if a password
  // is configured; otherwise behave like before (hidden / 404).
  if (!config.adminPassword) return res.status(404).send("not found");
  res.render("admin/claim", { error: false });
});

adminRouter.get("/debug", requireAdmin, (_req, res) => {
  const rows = db.listRecentDebugLogs({ limit: 200 });
  const logs = rows.map((r) => {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(r.data);
    } catch {
      parsed = r.data;
    }
    return { ...r, pretty: JSON.stringify(parsed, null, 2) };
  });
  res.render("admin/debug", { logs });
});

adminRouter.get("/users/:userId", requireAdmin, (req, res) => {
  const userId = req.params.userId;
  const user = db.getUser({ id: userId });
  if (!user) return res.status(404).send("not found");
  const photos = db.listPhotosByUser({ user_id: userId });
  res.render("admin/user", { user, photos });
});

adminRouter.post("/claim", (req, res) => {
  if (!req.isAuthenticated()) return res.status(404).send("not found");
  const user = req.user!;
  if (user.is_admin === 1) return res.redirect("/admin");
  if (!config.adminPassword) return res.status(404).send("not found");
  const password = (req.body?.password ?? "").toString();
  if (!passwordsMatch(password, config.adminPassword)) {
    return res.status(401).render("admin/claim", { error: true });
  }
  db.setAdmin({ id: user.id, is_admin: 1 });
  res.redirect("/admin");
});

adminRouter.get("/download", requireAdmin, (_req, res) => {
  const photos = db.listAllPhotos();

  res.setHeader("Content-Type", "application/zip");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="photobooth-${Date.now()}.zip"`
  );

  const zip = archiver("zip", { zlib: { level: 6 } });
  zip.on("error", (err) => {
    console.error("zip error:", err);
    res.status(500).end();
  });
  zip.pipe(res);

  const csvRows: string[] = [
    [
      "user_id",
      "email",
      "preferred_name",
      "photo_filename",
      "dimensions",
      "is_current",
      "taken_at",
    ]
      .map(csvEscape)
      .join(","),
  ];

  for (const p of photos) {
    const fullPath = path.join(config.photosDir, p.filename);
    if (!fs.existsSync(fullPath)) continue;
    const namePart = sanitizeFilenameSegment(p.preferred_name || "user");
    const idPart = p.user_id.slice(0, 8);
    const tsPart = p.taken_at.replace(/[^0-9]/g, "");
    const archiveName = `photos/${namePart}-${idPart}-${tsPart}.jpg`;
    zip.file(fullPath, { name: archiveName });
    csvRows.push(
      [
        p.user_id,
        p.email,
        p.preferred_name,
        archiveName,
        p.dimensions,
        p.is_current ? "true" : "false",
        p.taken_at,
      ]
        .map(csvEscape)
        .join(",")
    );
  }

  zip.append(csvRows.join("\n") + "\n", { name: "manifest.csv" });
  zip.finalize();
});
