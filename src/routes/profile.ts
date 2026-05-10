import express from "express";
import { requireAuth } from "../auth.js";
import { db } from "../db.js";

export const profileRouter = express.Router();

profileRouter.post("/profile", requireAuth, (req, res) => {
  const raw = (req.body?.preferred_name ?? "").toString().trim();
  if (!raw) {
    return res.status(400).send("preferred_name is required");
  }
  const name = raw.slice(0, 80);
  const user = req.user!;
  db.setPreferredName({ id: user.id, preferred_name: name });
  user.preferred_name = name;

  if (req.accepts(["html", "json"]) === "json") {
    return res.json({ preferred_name: name });
  }

  const photos = db.listPhotosByUser({ user_id: user.id });
  res.render("capture/camera", {
    email: user.email,
    preferredName: name,
    photos,
    wrapped: false,
  });
});
