import express from "express";
import session from "express-session";
import passport from "passport";
import { Strategy as GoogleStrategy, Profile } from "passport-google-oauth20";
import Database from "better-sqlite3";
import SQLiteStoreFactory from "better-sqlite3-session-store";
import path from "node:path";
import { config } from "./config.js";
import { db, UserRow } from "./db.js";

declare global {
  namespace Express {
    interface User extends UserRow {}
  }
}

const SQLiteStore = SQLiteStoreFactory(session);
const sessionDb = new Database(path.join(config.dataDir, "sessions.db"));

if (config.google.clientId && config.google.clientSecret) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: config.google.clientId,
        clientSecret: config.google.clientSecret,
        callbackURL: `${config.publicUrl}/auth/google/callback`,
        scope: ["profile", "email"],
      },
      (
        _accessToken: string,
        _refreshToken: string,
        profile: Profile,
        done: (err: Error | null, user?: UserRow) => void
      ) => {
        const email = profile.emails?.[0]?.value;
        if (!email) {
          return done(new Error("Google account did not return an email"));
        }
        const googleName = profile.displayName || null;
        const user = db.upsertUser({
          id: profile.id,
          email,
          google_name: googleName,
        });
        done(null, user);
      }
    )
  );
} else {
  console.warn(
    "[auth] GOOGLE_CLIENT_ID/SECRET not set — sign-in will not work. " +
      "Copy .env.example to .env and fill them in."
  );
}

passport.serializeUser((user: UserRow, done) => done(null, user.id));
passport.deserializeUser((id: string, done) => {
  const user = db.getUser({ id });
  done(null, user ?? false);
});

export function installAuth(app: express.Express): void {
  app.use(
    session({
      store: new SQLiteStore({ client: sessionDb, expired: { clear: true } }),
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        secure: config.isProduction,
        sameSite: "lax",
        maxAge: 1000 * 60 * 60 * 24 * 30,
      },
    })
  );
  app.use(passport.initialize());
  app.use(passport.session());
}

export function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (req.isAuthenticated()) return next();
  res.status(401).send("not signed in");
}

export function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (req.isAuthenticated() && req.user.is_admin === 1) return next();
  res.status(404).send("not found");
}
