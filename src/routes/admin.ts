import express from "express";
import archiver from "archiver";
import fs from "node:fs";
import path from "node:path";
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

adminRouter.get("/", requireAdmin, (_req, res) => {
  const users = db.listAllUsersWithPhotoCounts().map((u) => ({
    ...u,
    photos: db.listPhotosByUser({ user_id: u.id }),
  }));
  const totalPhotos = users.reduce((sum, u) => sum + u.photo_count, 0);
  res.render("admin/index", { users, totalPhotos });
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
