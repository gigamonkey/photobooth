import "dotenv/config";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import "./db.js";
import { installAuth } from "./auth.js";
import { authRouter } from "./routes/auth.js";
import { pagesRouter } from "./routes/pages.js";
import { profileRouter } from "./routes/profile.js";
import { photoRouter } from "./routes/photo.js";
import { adminRouter } from "./routes/admin.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

fs.mkdirSync(config.photosDir, { recursive: true });

const app = express();

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, "..", "public")));

installAuth(app);

app.get("/healthz", (_req, res) => {
  res.json({ ok: true });
});

app.use("/auth", authRouter);
app.use("/admin", adminRouter);
app.use("/", profileRouter);
app.use("/", photoRouter);
app.use("/", pagesRouter);

app.listen(config.port, () => {
  console.log(`photobooth listening on http://localhost:${config.port}`);
});
