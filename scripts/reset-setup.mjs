// Dev convenience: re-run the first-run setup wizard. Refuses in production.
// Clears app.setup and every saved sign-in/email/address setting (auth.*, email.*, app.urlOverride), all password hashes, login codes and rate-limit rows. Users and data stay.
import { PrismaClient } from "@prisma/client";

if (process.env.NODE_ENV === "production" || process.env.VERCEL) {
  console.error("reset-setup refuses to run in production.");
  process.exit(1);
}
const KEYS = ["auth.methods", "auth.google", "auth.signup", "email.provider", "email.verifiedAt", "app.setup", "app.urlOverride"];
const db = new PrismaClient();
try {
  const a = await db.appSetting.deleteMany({ where: { key: { in: KEYS } } });
  const u = await db.user.updateMany({ data: { passwordHash: null, passwordUpdatedAt: null, failedLoginCount: 0, lockedUntil: null } });
  const c = await db.loginCode.deleteMany({});
  const r = await db.authRateLimit.deleteMany({});
  console.log(`Setup reset: ${a.count} setting rows, ${u.count} users cleared of passwords, ${c.count} codes, ${r.count} throttle rows.`);
  console.log("Open /setup to run the wizard again. Saved sign-in methods, keys and address override were cleared too: this is a clean first run.");
} finally {
  await db.$disconnect();
}
