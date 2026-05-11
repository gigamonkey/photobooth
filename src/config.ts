import path from "node:path";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const dataDir = path.resolve(process.env.DATA_DIR ?? "./data");

export const config = {
  port: Number(process.env.PORT ?? 4000),
  publicUrl: process.env.PUBLIC_URL ?? "http://localhost:4000",
  dataDir,
  dbPath: path.join(dataDir, "photobooth.db"),
  photosDir: path.join(dataDir, "photos"),
  sessionSecret: process.env.SESSION_SECRET ?? "dev-only-insecure-secret",
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  },
  // Optional. If set, a signed-in user who visits /admin can enter this
  // password to promote themselves to admin. Useful for bootstrapping the
  // first admin on a fresh deployment. Leave empty to disable the flow.
  adminPassword: process.env.ADMIN_PASSWORD ?? "",
  isProduction: process.env.NODE_ENV === "production",
  required,
};
