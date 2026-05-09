import express from "express";
import { requireAuth } from "../auth.js";
import { listPhotosByUser, setPreferredName } from "../db.js";

export const profileRouter = express.Router();

profileRouter.post("/profile", requireAuth, (req, res) => {
  const raw = (req.body?.preferred_name ?? "").toString().trim();
  if (!raw) {
    return res.status(400).send("preferred_name is required");
  }
  const name = raw.slice(0, 80);
  const user = req.user!;
  setPreferredName(user.id, name);
  user.preferred_name = name;

  const photos = listPhotosByUser(user.id);
  res.render("capture/camera", {
    email: user.email,
    preferredName: name,
    photos,
    wrapped: false,
  });
});
