import express from "express";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { requireAuth } from "../auth.js";
import { insertPhoto, getPhoto, deletePhoto, setCroppedFilename } from "../db.js";

export const photoRouter = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB
});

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
    const photo = insertPhoto(user.id, filename);

    res.render("partials/photo-thumb", { photo, canDelete: true });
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

photoRouter.delete("/photos/:id", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).send("bad id");
  const photo = getPhoto(id);
  if (!photo) return res.status(404).send("not found");
  const user = req.user!;
  if (photo.user_id !== user.id && user.is_admin !== 1) {
    return res.status(404).send("not found");
  }
  unlinkIfExists(path.join(config.photosDir, photo.filename));
  if (photo.cropped_filename) {
    unlinkIfExists(path.join(config.photosDir, photo.cropped_filename));
  }
  deletePhoto(id);
  res.status(200).send("");
});

photoRouter.get("/photos/:id/edit", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).send("not found");
  const photo = getPhoto(id);
  if (!photo) return res.status(404).send("not found");
  const user = req.user!;
  if (photo.user_id !== user.id && user.is_admin !== 1) {
    return res.status(404).send("not found");
  }
  res.render("edit", { photo });
});

photoRouter.post(
  "/photos/:id/crop",
  requireAuth,
  upload.single("photo"),
  (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(404).send("not found");
    const photo = getPhoto(id);
    if (!photo) return res.status(404).send("not found");
    const user = req.user!;
    if (photo.user_id !== user.id && user.is_admin !== 1) {
      return res.status(404).send("not found");
    }
    const file = req.file;
    if (!file) return res.status(400).send("missing photo file");
    if (!file.mimetype.startsWith("image/jpeg")) {
      return res.status(400).send("photo must be image/jpeg");
    }
    // base.jpg → base-cropped.jpg, matching the user's request:
    // <userId>-<timestamp>-cropped.jpg
    const base = photo.filename.replace(/\.jpg$/, "");
    const croppedFilename = `${base}-cropped.jpg`;
    fs.writeFileSync(
      path.join(config.photosDir, croppedFilename),
      file.buffer
    );
    setCroppedFilename(id, croppedFilename);
    res.status(200).send(croppedFilename);
  }
);
