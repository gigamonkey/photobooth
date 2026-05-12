import express from "express";
import { db } from "../db.js";

export const debugRouter = express.Router();

debugRouter.post(
  "/debug",
  express.json({ limit: "32kb" }),
  (req, res) => {
    const userId = req.user?.id ?? null;
    let data = "";
    try {
      data = JSON.stringify(req.body ?? {});
    } catch {
      data = "{}";
    }
    db.insertDebugLog({ user_id: userId, data });
    res.status(204).end();
  }
);
