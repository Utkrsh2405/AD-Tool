// One-step local setup: create/complete .env, then create the database tables. Safe to re-run.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";

const fresh = !existsSync(".env");
let env = readFileSync(fresh ? ".env.example" : ".env", "utf8");
const secrets = {
  AUTH_SECRET: () => randomBytes(32).toString("base64"),
  ENCRYPTION_KEY_V1: () => randomBytes(32).toString("base64"),
  PII_HASH_SALT: () => randomBytes(16).toString("hex"),
  CRON_SECRET: () => randomBytes(24).toString("hex"),
};
for (const [key, make] of Object.entries(secrets)) {
  // Only blank values are filled; an existing secret is never replaced.
  const blank = new RegExp(`^${key}=[ \\t]*(#.*)?(?=\\r?$)`, "m");
  if (blank.test(env)) env = env.replace(blank, () => `${key}=${make()}`);
  else if (!new RegExp(`^${key}=`, "m").test(env)) env += `\n${key}=${make()}\n`;
}
writeFileSync(".env", env);
console.log(fresh ? "Created .env with new secrets." : "Checked .env (filled any missing secrets).");

try {
  execSync("npx prisma db push --skip-generate", { stdio: "inherit" });
} catch {
  console.error("\nCould not create the tables. Is PostgreSQL running? Start it, then run `npm run setup` again.");
  process.exit(1);
}
console.log("\nReady. Run `npm run dev` and open http://localhost:3000");
