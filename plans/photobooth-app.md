# Photobooth Web App — Implementation Plan

A web app where someone signs in with Google, takes a picture of themself with
their device's camera, and saves it to the server along with their identity
info. Plus a QR-code page pointing at the capture page, and an admin page that
downloads everyone's photos + metadata as a zip.

## Confirmed decisions

1. **Stack: Express + htmx + EJS templates + TypeScript + SQLite
   (better-sqlite3).** Server-rendered pages, htmx for dynamic swaps, plain JS
   only where unavoidable (the camera capture itself).
2. **Auth: Passport + `passport-google-oauth20`, session stored via
   `express-session` with a SQLite session store
   (`better-sqlite3-session-store`).** Google `sub` and email captured on
   first sign-in and upserted into `users`.
3. **Photos: local filesystem under `data/photos/`.** Metadata in SQLite at
   `data/photobooth.db`.
4. **Retakes: keep all.** Users can delete their own photos; admins can
   delete any photo.
5. **Admin bootstrap: `scripts/make-admin.ts` CLI** that flips `is_admin = 1`
   on a row by email.
6. **Deploy: Fly.io**, single machine, one persistent volume mounted at
   `/data` holding both the SQLite DB and the photos directory. HTTPS handled
   by Fly's edge, so `getUserMedia` works on iOS without extra cert work.

## Data model

SQLite, two tables (plus the session-store table, which the lib creates):

```sql
CREATE TABLE users (
  id             TEXT PRIMARY KEY,        -- Google `sub`
  email          TEXT NOT NULL,
  preferred_name TEXT,
  is_admin       INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE photos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id   TEXT NOT NULL REFERENCES users(id),
  filename  TEXT NOT NULL,                 -- relative to data/photos/
  taken_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX photos_user_id_idx ON photos(user_id);
```

## Routes

### Public

- `GET /` — capture page. Server inspects session and renders one of three
  states:
  1. **Signed out**: "Sign in with Google" link to `/auth/google`.
  2. **Signed in, no `preferred_name`**: name form (htmx `hx-post="/profile"`).
  3. **Signed in with name**: camera UI partial.
- `GET /qr` — full-screen QR pointing at the deployment's canonical URL
  (`PUBLIC_URL` env). Public, no auth.

### Auth

- `GET /auth/google` — kicks off OAuth.
- `GET /auth/google/callback` — Passport callback; upsert user, redirect to `/`.
- `POST /auth/logout` — clears session.

### Profile / capture API

- `POST /profile` — htmx form post; sets `preferred_name`; returns the camera
  UI partial (htmx swaps it in).
- `POST /photo` — accepts a jpeg blob (`multipart/form-data` via `multer`,
  memory storage); writes file to `data/photos/`, inserts row, returns the
  "thanks / take another" partial including the user's existing photos with
  delete buttons.
- `DELETE /photos/:id` — htmx `hx-delete`; only succeeds if the photo's
  `user_id` matches the session user (or user is admin); removes file + row;
  returns empty so htmx removes the element.
- `GET /photos/:filename` — owner-or-admin access; streams a photo file from
  `data/photos/`. Path is DB-validated to prevent traversal.

### Admin

- `GET /admin` — gated on `is_admin`; lists users with their photos
  (thumbnails). Admin photo delete reuses `DELETE /photos/:id` (the route
  allows admins to delete any photo).
- `GET /admin/download` — streams a zip via `archiver`:
  - `manifest.csv` — `user_id, email, preferred_name, photo_filename, taken_at`
  - `photos/<sanitized_name>-<userid_prefix>-<timestamp>.jpg`

Non-admins hitting any `/admin*` route get a 404 (don't reveal it exists).

## htmx usage

- Sign-in is a plain link (full-page redirect through Google).
- Preferred-name form: `hx-post="/profile" hx-swap="outerHTML"` — server
  returns the camera-UI partial.
- After save: the JS upload posts to `/photo` with `Hx-Request: true` header
  and swaps the response into the page (`htmx.ajax` from JS, or a manual
  `htmx.swap` call after `fetch`). Keeps the thanks/retake flow consistent.
- Photo delete (user's own page and admin page): each `<li>` has
  `hx-delete="/photos/123" hx-target="closest li" hx-swap="outerHTML"` and
  renders to nothing on success.

## Camera UI (the unavoidable JS)

Lives in `public/camera.js`, loaded by the camera partial.

- `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })`
  ('user' = front camera on phones, default cam on desktop).
- Render stream into `<video autoplay playsinline muted>`. `playsinline` is
  required on iOS or it fullscreens.
- "Start camera" button gates the first `getUserMedia` call — iOS requires a
  user gesture.
- Mirror the preview (`transform: scaleX(-1)`) so it feels like a mirror;
  capture from the un-mirrored canvas so the file isn't flipped.
- 3-2-1 countdown overlay before capture.
- Capture: draw current `<video>` frame to a hidden `<canvas>`, then
  `canvas.toBlob(blob => ..., 'image/jpeg', 0.9)`. Default size 1280×960.
- Show captured photo + Retake / Save buttons. Save → `fetch('/photo',
  {method:'POST', body: formData, headers:{'Hx-Request':'true'}})`, swap
  response HTML into the container.
- Permission-denied state with explanation + retry button.

## Project layout

```
src/
  server.ts              # express app, middleware, route mounts
  db.ts                  # better-sqlite3 singleton + migrations on boot
  auth.ts                # passport config, requireAuth/requireAdmin middleware
  routes/
    pages.ts             # GET /, /qr
    auth.ts              # /auth/*
    profile.ts           # POST /profile
    photo.ts             # POST /photo, GET /photos/:filename
    admin.ts             # /admin, /admin/photos/:id, /admin/download
  views/
    layout.ejs
    capture/signed-out.ejs
    capture/name-form.ejs
    capture/camera.ejs
    capture/thanks.ejs
    qr.ejs
    admin/index.ejs
  lib/
    photos.ts            # save/list/delete helpers
    zip.ts               # admin zip streaming
    sanitize.ts          # filename sanitizer
public/
  camera.js
  styles.css
scripts/
  make-admin.ts          # CLI: node --import tsx scripts/make-admin.ts <email>
data/                    # gitignored; on Fly this is the volume mount
  photobooth.db
  photos/
Dockerfile
fly.toml
.dockerignore
package.json
tsconfig.json
.env.example
README.md
```

`DATA_DIR` env var (default `./data`) controls where the DB and photos live,
so Fly can point it at `/data`.

## Fly.io deployment specifics

- **App**: `bhs-photobooth`, region `sjc`. Public URL =
  `https://bhs-photobooth.fly.dev`.
- **Volume**: `fly volumes create photobooth_data --size 1 --region sjc`.
  Mount at `/data`. Single instance only (Fly volumes are single-attach), so
  set `min_machines_running = 1` and `auto_stop_machines = "suspend"`.
- **fly.toml** essentials:
  ```toml
  app = "bhs-photobooth"
  primary_region = "sjc"

  [build]
  [env]
    DATA_DIR = "/data"
    PORT = "8080"
    PUBLIC_URL = "https://bhs-photobooth.fly.dev"
  [http_service]
    internal_port = 8080
    force_https = true
    auto_stop_machines = "suspend"
    min_machines_running = 1
  [[mounts]]
    source = "photobooth_data"
    destination = "/data"
  ```
- **Dockerfile**: `node:20-slim` base, multi-stage (build → runtime), runtime
  stage runs `node dist/server.js`. Declare `VOLUME /data` so the dir exists
  even before the volume mounts.
- **Secrets**:
  ```
  fly secrets set GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... SESSION_SECRET=...
  ```
- **Google OAuth setup**: in Google Cloud Console, authorized redirect URI =
  `https://bhs-photobooth.fly.dev/auth/google/callback`. Authorized JS origin
  = `https://bhs-photobooth.fly.dev`.
- **Admin bootstrap on Fly**: `fly ssh console -C "node --import tsx
  scripts/make-admin.ts you@example.com"` (the user must have signed in once
  first so the row exists).

## Implementation phases

Each phase ends with something runnable.

1. **Scaffold.** `npm init`, install express/ejs/better-sqlite3/passport/etc.,
   tsconfig, basic server with one route. `npm run dev` works.
2. **DB + migrations.** `db.ts` with `CREATE TABLE IF NOT EXISTS` on boot.
   Smoke test by inserting a row from a script.
3. **Google OAuth.** Passport config, sign-in/callback/logout, session store,
   user upsert on first sign-in. `/` renders signed-out vs. signed-in state.
4. **Preferred-name flow.** htmx form → `/profile` → camera-UI partial swap.
5. **Camera capture + save.** `camera.js`, `/photo` endpoint, files land in
   `DATA_DIR/photos/`. Test on desktop Chrome.
6. **Mobile test pass.** Deploy a preliminary version to Fly (so we have
   HTTPS), test on iOS Safari + Android Chrome, fix what breaks.
7. **QR page.** `/qr` renders a big QR via the `qrcode` package server-side
   to inline SVG, encoding `PUBLIC_URL`.
8. **Admin page.** `/admin` with photo grid, gated on `is_admin`. `make-admin.ts`
   CLI.
9. **Photo delete.** `DELETE /photos/:id` with owner-or-admin check; htmx
   `hx-delete` buttons on the user's capture page and on the admin page.
10. **Admin zip download.** Streaming `archiver` response with manifest.csv.
11. **Polish.** Countdown overlay, permission-denied UX, 404 for non-admin
    `/admin` access, mobile layout pass, README with full setup (Google OAuth
    creation steps + Fly deploy steps).
