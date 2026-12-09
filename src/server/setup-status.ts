import { env } from "./env";
import { db } from "./db";
import { redis } from "./redis";
import { appOriginNoRequest } from "./url";

export interface PlatformSetup {
  /** True when one-click OAuth credentials are all present. */
  oauth: boolean;
  /** Env var names still missing for one-click OAuth. */
  missing: string[];
}

function check(vars: Record<string, string | undefined>): PlatformSetup {
  const missing = Object.entries(vars).filter(([, v]) => !v).map(([k]) => k);
  return { oauth: missing.length === 0, missing };
}

/** Which platforms can use one-click OAuth. Never throws. */
export async function getPlatformSetupStatus(): Promise<{ shopify: PlatformSetup; meta: PlatformSetup; google: PlatformSetup; appUrl: string }> {
  let e: ReturnType<typeof env> | null = null;
  try { e = env(); } catch { /* invalid env: report everything as missing */ }
  return {
    shopify: check({ SHOPIFY_API_KEY: e?.SHOPIFY_API_KEY, SHOPIFY_API_SECRET: e?.SHOPIFY_API_SECRET }),
    meta: check({ META_APP_ID: e?.META_APP_ID, META_APP_SECRET: e?.META_APP_SECRET }),
    google: check({
      GOOGLE_CLIENT_ID: e?.GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET: e?.GOOGLE_CLIENT_SECRET,
    }),
    appUrl: await appOriginNoRequest(),
  };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (err) => { clearTimeout(t); reject(err); });
  });
}

export async function checkDatabase(): Promise<boolean> {
  try { await withTimeout(db.$queryRaw`SELECT 1`, 1500); return true; } catch { return false; }
}

/** Redis ping with a 1 second timeout. */
export async function checkRedis(): Promise<boolean> {
  try { return (await withTimeout(redis().ping(), 1000)) === "PONG"; } catch { return false; }
}

export function isLocalUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".localhost");
  } catch { return true; }
}

export interface ReadinessItem { name: string; required: boolean; present: boolean; why: string; group: "Core" | "Security" | "Database" | "Background jobs" | "Integrations" | "Email & files" }

export interface Readiness {
  onVercel: boolean;
  production: boolean;
  items: ReadinessItem[];
  missingRequired: string[];
}

const has = (n: string) => !!process.env[n]?.trim();

/** Names only, never values. Required items are those a live deployment cannot run safely without. */
export function getDeploymentReadiness(opts: { setupComplete: boolean }): Readiness {
  const onVercel = !!process.env.VERCEL;
  const production = process.env.NODE_ENV === "production";
  const it = (name: string, required: boolean, why: string, group: ReadinessItem["group"]): ReadinessItem => ({ name, required, present: has(name), why, group });
  const items: ReadinessItem[] = [
    it("DATABASE_URL", true, "Where your data is stored (use the pooled Neon address).", "Database"),
    it("DIRECT_URL", onVercel, "Direct database address used for updates to the tables.", "Database"),
    it("AUTH_SECRET", true, "Signs login cookies. Any long random text.", "Security"),
    it("ENCRYPTION_KEY_V1", true, "Locks saved passwords and tokens in the database.", "Security"),
    it("PII_HASH_SALT", production, "Protects customer emails and phones (16+ characters).", "Security"),
    it("SETUP_KEY", production && !opts.setupComplete, "The code you type on first visit so strangers cannot claim your workspace.", "Security"),
    it("ADMIN_EMAIL", false, "Only this email may claim the first-run setup.", "Security"),
    it("CRON_SECRET", onVercel, "Lets Vercel's scheduler call your sync jobs safely.", "Background jobs"),
    it("REDIS_URL", false, "Queue for background syncs (Upstash or any Redis). A worker must run elsewhere.", "Background jobs"),
    it("APP_URL", false, "Optional. Leave empty so the app follows your domain.", "Core"),
    it("SHOPIFY_API_KEY", false, "One-click Shopify connect.", "Integrations"),
    it("SHOPIFY_API_SECRET", false, "One-click Shopify connect.", "Integrations"),
    it("META_APP_ID", false, "One-click Meta connect.", "Integrations"),
    it("META_APP_SECRET", false, "One-click Meta connect.", "Integrations"),
    it("GOOGLE_CLIENT_ID", false, "Google sign-in and Google Ads (can also be saved in setup).", "Integrations"),
    it("GOOGLE_CLIENT_SECRET", false, "Google sign-in and Google Ads (can also be saved in setup).", "Integrations"),
    it("RESEND_API_KEY", false, "Sends sign-in codes and report emails (can also be saved in setup).", "Email & files"),
    it("S3_BUCKET", false, "File storage for creatives and reports. Required on Vercel: its disk is read-only.", "Email & files"),
  ];
  return { onVercel, production, items, missingRequired: items.filter((i) => i.required && !i.present).map((i) => i.name) };
}
