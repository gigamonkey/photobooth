import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id             TEXT PRIMARY KEY,
    email          TEXT NOT NULL,
    preferred_name TEXT,
    is_admin       INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS photos (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id   TEXT NOT NULL REFERENCES users(id),
    filename  TEXT NOT NULL,
    taken_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS photos_user_id_idx ON photos(user_id);
`);

// Idempotent migration: add cropped_filename column if missing.
const photoCols = db.pragma("table_info(photos)") as { name: string }[];
if (!photoCols.some((c) => c.name === "cropped_filename")) {
  db.exec("ALTER TABLE photos ADD COLUMN cropped_filename TEXT");
}

export type UserRow = {
  id: string;
  email: string;
  preferred_name: string | null;
  is_admin: number;
  created_at: string;
  updated_at: string;
};

export type PhotoRow = {
  id: number;
  user_id: string;
  filename: string;
  cropped_filename: string | null;
  taken_at: string;
};

const upsertUserStmt = db.prepare(`
  INSERT INTO users (id, email)
  VALUES (@id, @email)
  ON CONFLICT(id) DO UPDATE SET
    email = excluded.email,
    updated_at = datetime('now')
  RETURNING *
`);

export function upsertUser(id: string, email: string): UserRow {
  return upsertUserStmt.get({ id, email }) as UserRow;
}

const getUserStmt = db.prepare("SELECT * FROM users WHERE id = ?");
export function getUser(id: string): UserRow | undefined {
  return getUserStmt.get(id) as UserRow | undefined;
}

const setPreferredNameStmt = db.prepare(`
  UPDATE users
  SET preferred_name = ?, updated_at = datetime('now')
  WHERE id = ?
`);
export function setPreferredName(id: string, name: string): void {
  setPreferredNameStmt.run(name, id);
}

const setAdminStmt = db.prepare(`
  UPDATE users SET is_admin = ?, updated_at = datetime('now') WHERE id = ?
`);
export function setAdmin(id: string, isAdmin: boolean): number {
  return setAdminStmt.run(isAdmin ? 1 : 0, id).changes;
}

const findUserByEmailStmt = db.prepare("SELECT * FROM users WHERE email = ?");
export function findUserByEmail(email: string): UserRow | undefined {
  return findUserByEmailStmt.get(email) as UserRow | undefined;
}

const insertPhotoStmt = db.prepare(`
  INSERT INTO photos (user_id, filename) VALUES (?, ?) RETURNING *
`);
export function insertPhoto(userId: string, filename: string): PhotoRow {
  return insertPhotoStmt.get(userId, filename) as PhotoRow;
}

const getPhotoStmt = db.prepare("SELECT * FROM photos WHERE id = ?");
export function getPhoto(id: number): PhotoRow | undefined {
  return getPhotoStmt.get(id) as PhotoRow | undefined;
}

const deletePhotoStmt = db.prepare("DELETE FROM photos WHERE id = ?");
export function deletePhoto(id: number): number {
  return deletePhotoStmt.run(id).changes;
}

const setCroppedFilenameStmt = db.prepare(
  "UPDATE photos SET cropped_filename = ? WHERE id = ?"
);
export function setCroppedFilename(id: number, filename: string | null): void {
  setCroppedFilenameStmt.run(filename, id);
}

const listPhotosByUserStmt = db.prepare(
  "SELECT * FROM photos WHERE user_id = ? ORDER BY taken_at DESC"
);
export function listPhotosByUser(userId: string): PhotoRow[] {
  return listPhotosByUserStmt.all(userId) as PhotoRow[];
}

const listAllUsersWithPhotosStmt = db.prepare(`
  SELECT u.*, COUNT(p.id) AS photo_count
  FROM users u
  LEFT JOIN photos p ON p.user_id = u.id
  GROUP BY u.id
  ORDER BY u.created_at DESC
`);
export function listAllUsersWithPhotoCounts(): (UserRow & { photo_count: number })[] {
  return listAllUsersWithPhotosStmt.all() as (UserRow & { photo_count: number })[];
}

const listAllPhotosStmt = db.prepare(`
  SELECT p.*, u.email, u.preferred_name
  FROM photos p
  JOIN users u ON u.id = p.user_id
  ORDER BY p.taken_at DESC
`);
export function listAllPhotos(): (PhotoRow & {
  email: string;
  preferred_name: string | null;
})[] {
  return listAllPhotosStmt.all() as (PhotoRow & {
    email: string;
    preferred_name: string | null;
  })[];
}

