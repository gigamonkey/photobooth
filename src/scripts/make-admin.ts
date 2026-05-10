import "dotenv/config";
import { db } from "../db.js";

const email = process.argv[2];
if (!email) {
  console.error("Usage: npm run make-admin <email>");
  process.exit(1);
}

const user = db.findUserByEmail({ email });
if (!user) {
  console.error(
    `No user with email ${email}. Have they signed in at least once?`
  );
  process.exit(1);
}

if (user.is_admin) {
  console.log(`${email} is already an admin.`);
  process.exit(0);
}

db.setAdmin({ id: user.id, is_admin: 1 });
console.log(`Granted admin to ${email} (id=${user.id}).`);
