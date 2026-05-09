# bhs-photobooth

A small web app where someone signs in with Google, takes a photo of themself
with their device's camera, and saves it to the server. Plus a QR-code page
pointing at the capture page, and an admin page that downloads everyone's
photos + metadata as a zip.

Built with: Express, htmx, EJS, Passport (Google OAuth), better-sqlite3, on
Fly.io with a persistent volume.

## Pages

- `/` — capture page. Sign in with Google → enter preferred name → take a
  photo. Logged-in users see their own photos and can delete them.
- `/qr` — full-screen QR code pointing at the deployment's public URL.
  Public, no auth.
- `/admin` — gated on `users.is_admin = 1`. Lists all users and their photos.
  Non-admins get a 404 (no info leak).
- `/admin/download` — streams a zip of all photos plus `manifest.csv`.

## Local development

### One-time: create Google OAuth credentials

1. Open the [Google Cloud Console](https://console.cloud.google.com/).
2. Create a project (or pick an existing one).
3. **APIs & Services → OAuth consent screen** → fill in the basics.
4. **APIs & Services → Credentials → Create Credentials → OAuth client ID**.
   - Application type: Web application.
   - Authorized JavaScript origins: `http://localhost:3000`
   - Authorized redirect URIs: `http://localhost:3000/auth/google/callback`
5. Copy the client ID and secret.

### Run

```bash
cp .env.example .env
# fill in GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SESSION_SECRET
npm install
npm run dev
```

Visit `http://localhost:3000`. Sign in once so your user row exists, then
make yourself admin:

```bash
npm run make-admin you@example.com
```

### Smoke test

`npx tsx scripts/smoke-test.ts` spins up a temporary server with a test-login
shortcut and exercises the whole flow (no real OAuth needed). All 17
assertions should pass.

## Deploy to Fly.io

### One-time setup

```bash
# Install flyctl if you haven't: https://fly.io/docs/hands-on/install-flyctl/
fly auth login
fly apps create bhs-photobooth
fly volumes create photobooth_data --size 1 --region sjc
```

In the Google Cloud Console, **add** these to the OAuth client (keep the
localhost ones for dev):

- Authorized JavaScript origins: `https://bhs-photobooth.fly.dev`
- Authorized redirect URIs: `https://bhs-photobooth.fly.dev/auth/google/callback`

Set secrets on Fly:

```bash
fly secrets set \
  GOOGLE_CLIENT_ID=... \
  GOOGLE_CLIENT_SECRET=... \
  SESSION_SECRET="$(openssl rand -hex 32)"
```

### Deploy

```bash
fly deploy
```

### Bootstrap the first admin

The user must sign in once at `https://bhs-photobooth.fly.dev` so their row
exists. Then:

```bash
fly ssh console -C "node /app/dist/scripts/make-admin.js you@example.com"
```

### Backup / restore

Everything lives under `/data` on the volume:

```bash
fly ssh console -C "tar czf - -C /data ." > photobooth-backup-$(date +%F).tgz
```

To restore, scp the tarball back and untar into `/data`.

## Project structure

```
src/
  server.ts              # express setup
  config.ts              # env vars and paths
  db.ts                  # better-sqlite3 + migrations + queries
  auth.ts                # passport + session + middleware
  routes/
    auth.ts              # /auth/google, /auth/google/callback, /auth/logout
    pages.ts             # GET /, GET /qr
    profile.ts           # POST /profile
    photo.ts             # POST /photo, GET /photos/:filename, DELETE /photos/:id
    admin.ts             # GET /admin, GET /admin/download
  views/                 # ejs templates
  scripts/make-admin.ts  # CLI: grant admin by email
public/
  camera.js              # getUserMedia + capture + upload
  styles.css
data/                    # gitignored; DB and photos live here
```

## Notes

- Photos are JPEG, 1280×960 at quality 0.9. Browser does the encode.
- The QR code encodes whatever `PUBLIC_URL` is set to.
- `getUserMedia` requires a secure context (HTTPS) on iOS Safari. Local dev
  works because `localhost` is treated as secure; production works because
  Fly's edge is HTTPS.
- Single Fly machine only — Fly volumes are single-attach, so there's nowhere
  to scale to. That's fine for one photobooth event.
