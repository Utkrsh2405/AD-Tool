import { hkdfSync } from "node:crypto";
import { z } from "zod";

const schema = z.object({
  APP_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string(),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  AUTH_SECRET: z.string().min(16),
  ENCRYPTION_ACTIVE_KEY_ID: z.coerce.number().int().default(1),
  PII_HASH_SALT: z.string().optional(),
  GOOGLE_ADS_API_VERSION: z.string().default("v26"),
  SHOPIFY_API_KEY: z.string().optional(),
  SHOPIFY_API_SECRET: z.string().optional(),
  SHOPIFY_API_VERSION: z.string().default("2026-10"),
  SHOPIFY_SCOPES: z.string().default("read_orders,read_products,read_inventory"),
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_API_VERSION: z.string().default("v25.0"),
  META_SCOPES: z.string().default("ads_management,ads_read,business_management,catalog_management"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_ADS_DEVELOPER_TOKEN: z.string().optional(),
  GOOGLE_ADS_LOGIN_CUSTOMER_ID: z.string().optional(),
  GOOGLE_SCOPES: z
    .string()
    .default("https://www.googleapis.com/auth/adwords,https://www.googleapis.com/auth/content,openid,email,profile"),
  CRON_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

/** Lazily parsed so `next build` does not need secrets. */
export function env(): Env {
  if (cached) return cached;
  const e = schema.parse(process.env);
  // Without PII_HASH_SALT, production derives a private one from AUTH_SECRET. Changing either later changes the hashes.
  if (process.env.NODE_ENV === "production" && !e.PII_HASH_SALT)
    e.PII_HASH_SALT = Buffer.from(hkdfSync("sha256", e.AUTH_SECRET, "", "adpilot-pii-salt-v1", 32)).toString("hex");
  // No silent public salt in production: hashes would be reversible from a DB dump.
  if (process.env.NODE_ENV === "production" && (e.PII_HASH_SALT?.length ?? 0) < 16)
    throw new Error("PII_HASH_SALT (min 16 chars) is required in production");
  return (cached = e);
}

/** Throws a user-friendly error if a platform's credentials are missing. */
export function requireEnv<K extends keyof Env>(...keys: K[]): { [P in K]-?: NonNullable<Env[P]> } {
  const e = env();
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (!e[k]) throw new Error(`Missing environment variable ${String(k)}`);
    out[k as string] = e[k];
  }
  return out as { [P in K]-?: NonNullable<Env[P]> };
}

// OAuth callback URLs follow the live domain: see redirectUri() in src/server/url.ts.

/** Drops the parsed-env cache so credentials saved at runtime are picked up without a restart. */
export function resetEnvCache() { cached = undefined; }
