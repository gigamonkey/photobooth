import express from "express";
import QRCode from "qrcode";
import { db } from "../db.js";
import { config } from "../config.js";

export const pagesRouter = express.Router();

pagesRouter.get("/qr", async (_req, res) => {
  const url = config.publicUrl;
  const svg = await QRCode.toString(url, {
    type: "svg",
    margin: 1,
    width: 600,
    color: { dark: "#000000", light: "#ffffff" },
  });
  res.render("qr", { url, svg });
});

pagesRouter.get("/", (req, res) => {
  if (!req.isAuthenticated()) {
    return res.render("capture/signed-out", {
      authFailed: req.query.auth === "failed",
    });
  }
  const user = req.user;
  if (!user.preferred_name) {
    return res.render("capture/name-form", {
      email: user.email,
      preferredName: user.preferred_name ?? user.google_name ?? "",
    });
  }
  const photos = db.listPhotosByUser({ user_id: user.id });
  res.render("capture/camera", {
    email: user.email,
    preferredName: user.preferred_name,
    photos,
  });
});
