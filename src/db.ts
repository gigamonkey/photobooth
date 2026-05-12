import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { DB } from "pugsql";
import { config } from "./config.js";

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sqlDir = path.join(__dirname, "sql");

export type UserRow = {
  id: string;
  email: string;
  google_name: string | null;
  preferred_name: string | null;
  is_admin: number;
  created_at: string;
  updated_at: string;
};

export type PhotoRow = {
  id: number;
  user_id: string;
  filename: string;
  dimensions: string | null;
  taken_at: string;
};

export type PhotoRowWithCurrent = PhotoRow & { is_current: number };

export type CurrentPhotoRow = {
  user_id: string;
  photo_id: number;
  set_at: string;
};

export type RunResult = { changes: number; lastInsertRowid: number | bigint };

export interface Queries {
  getUser(args: { id: string }): UserRow | undefined;
  findUserByEmail(args: { email: string }): UserRow | undefined;
  upsertUser(args: {
    id: string;
    email: string;
    google_name: string | null;
  }): UserRow;
  setPreferredName(args: { id: string; preferred_name: string }): RunResult;
  setAdmin(args: { id: string; is_admin: number }): number;

  insertPhoto(args: {
    user_id: string;
    filename: string;
    dimensions: string | null;
  }): PhotoRow;
  getPhoto(args: { id: number }): PhotoRow | undefined;
  deletePhoto(args: { id: number }): number;
  listPhotosByUser(args: { user_id: string }): PhotoRowWithCurrent[];
  listAllUsersWithPhotoCounts(): (UserRow & { photo_count: number })[];
  listAllPhotos(): (PhotoRow & {
    email: string;
    preferred_name: string | null;
    is_current: number;
  })[];

  getCurrentPhoto(args: { user_id: string }): CurrentPhotoRow | undefined;
  setCurrentPhoto(args: { user_id: string; photo_id: number }): RunResult;
  clearCurrentPhoto(args: { user_id: string }): number;

  insertDebugLog(args: {
    user_id: string | null;
    data: string;
  }): RunResult;
  listRecentDebugLogs(args: { limit: number }): {
    id: number;
    user_id: string | null;
    data: string;
    created_at: string;
    email: string | null;
    preferred_name: string | null;
    google_name: string | null;
  }[];
}

const base = new DB(config.dbPath, path.join(sqlDir, "schema.sql"));

// Idempotent migrations on top of the schema (SQLite ≥ 3.35 for DROP COLUMN).
const photoCols = (
  base.db.pragma("table_info(photos)") as { name: string }[]
).map((c) => c.name);
if (!photoCols.includes("dimensions")) {
  base.db.exec("ALTER TABLE photos ADD COLUMN dimensions TEXT");
}
if (photoCols.includes("cropped_filename")) {
  base.db.exec("ALTER TABLE photos DROP COLUMN cropped_filename");
}

const userCols = (
  base.db.pragma("table_info(users)") as { name: string }[]
).map((c) => c.name);
if (!userCols.includes("google_name")) {
  base.db.exec("ALTER TABLE users ADD COLUMN google_name TEXT");
}

base.addQueries(path.join(sqlDir, "queries.sql"));

export const db = base as DB & Queries;
