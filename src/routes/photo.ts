import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { requireAuth } from "../auth.js";
import { db } from "../db.js";

export const photoRouter = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB
});

// Read width/height from a JPEG buffer by walking marker segments to a
// Start-of-Frame (SOFn) marker. Returns null on a malformed/non-JPEG.
function readJpegDimensions(
  buf: Buffer
): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    // RSTn (D0–D7) and TEM (01) are standalone — no length, no payload.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    if (i + 4 > buf.length) return null;
    const segLen = buf.readUInt16BE(i + 2);
    // SOFn markers: 0xC0–0xCF except DHT (C4), JPG (C8), DAC (CC).
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (i + 9 > buf.length) return null;
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      return { width, height };
    }
    i += 2 + segLen;
  }
  return null;
}

photoRouter.post(
  "/photo",
  requireAuth,
  upload.single("photo"),
  (req, res) => {
    const file = req.file;
    if (!file) return res.status(400).send("missing photo file");
    if (!file.mimetype.startsWith("image/jpeg")) {
      return res.status(400).send("photo must be image/jpeg");
    }
    const user = req.user!;
    const filename = `${user.id}-${Date.now()}.jpg`;
    const fullPath = path.join(config.photosDir, filename);
    fs.writeFileSync(fullPath, file.buffer);

    const dims = readJpegDimensions(file.buffer);
    const dimStr = dims ? `${dims.width}x${dims.height}` : null;
    const photo = db.insertPhoto({
      user_id: user.id,
      filename,
      dimensions: dimStr,
    });

    res.render("partials/photo-thumb", {
      photo,
      canDelete: true,
      canSetCurrent: true,
    });
  }
);

photoRouter.get("/photos/:filename", requireAuth, (req, res) => {
  const requested = req.params.filename;
  // Sanitize: only allow our own filename pattern, no traversal.
  if (!/^[a-zA-Z0-9_-]+\.jpg$/.test(requested)) {
    return res.status(404).send("not found");
  }
  const fullPath = path.join(config.photosDir, requested);
  // Owner-or-admin check by looking up the row whose filename matches.
  // (Filenames are unique by construction: `<userid>-<timestamp>.jpg`.)
  const userPrefix = requested.split("-")[0];
  const user = req.user!;
  if (user.id !== userPrefix && user.is_admin !== 1) {
    return res.status(404).send("not found");
  }
  if (!fs.existsSync(fullPath)) {
    return res.status(404).send("not found");
  }
  res.sendFile(fullPath);
});

function unlinkIfExists(fullPath: string): void {
  try {
    fs.unlinkSync(fullPath);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

photoRouter.post("/photos/:id/current", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).send("bad id");
  const photo = db.getPhoto({ id });
  if (!photo) return res.status(404).send("not found");
  const user = req.user!;
  // Owner-only: admins don't get to set someone else's current photo.
  if (photo.user_id !== user.id) {
    return res.status(404).send("not found");
  }
  const current = db.getCurrentPhoto({ user_id: user.id });
  if (current && current.photo_id === id) {
    db.clearCurrentPhoto({ user_id: user.id });
  } else {
    db.setCurrentPhoto({ user_id: user.id, photo_id: id });
  }
  const photos = db.listPhotosByUser({ user_id: user.id });
  res.render("partials/photo-list", {
    photos,
    canDelete: true,
    canSetCurrent: true,
  });
});

photoRouter.delete("/photos/:id", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).send("bad id");
  const photo = db.getPhoto({ id });
  if (!photo) return res.status(404).send("not found");
  const user = req.user!;
  if (photo.user_id !== user.id && user.is_admin !== 1) {
    return res.status(404).send("not found");
  }
  unlinkIfExists(path.join(config.photosDir, photo.filename));
  db.deletePhoto({ id });
  res.status(200).send("");
});

