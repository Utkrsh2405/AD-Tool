import { db } from "@/server/db";
import { decrypt, encrypt } from "@/server/crypto/vault";

/**
 * App-level settings stored in the AppSetting table, vault-encrypted (AES-256-GCM).
 *
 * PRECEDENCE: environment variables ALWAYS win over DB values for the same item
 * (AUTH_GOOGLE_ID/AUTH_GOOGLE_SECRET, RESEND_API_KEY, EMAIL_FROM, APP_URL). The DB value is what the
 * setup wizard saves, so it works on read-only hosts such as Vercel. Use `resolve*` helpers
 * rather than reading raw keys when you need the effective value.
 */
export interface SettingMap {
  "auth.methods": { password: boolean; emailOtp: boolean; google: boolean; otpAs: "LOGIN" | "SECOND_FACTOR" | "OFF" };
  "auth.google": { clientId: string; clientSecret: string };
  "auth.signup": { mode: "OWNER_ONLY" | "ALLOWLIST" | "ANYONE"; emails: string[]; domains: string[] };
  "email.provider": { provider: "RESEND" | "NONE"; apiKey: string; from: string };
  "email.verifiedAt": { at: string };
  "app.setup": { completedAt: string; completedByUserId: string; lastKnownOrigin: string };
  "app.urlOverride": { url: string };
}
export type SettingKey = keyof SettingMap;

export const DEFAULT_METHODS: SettingMap["auth.methods"] = { password: false, emailOtp: false, google: false, otpAs: "OFF" };
export const DEFAULT_SIGNUP: SettingMap["auth.signup"] = { mode: "OWNER_ONLY", emails: [], domains: [] };

const TTL_MS = 15_000; // short: serverless instances each keep their own cache
const cache = new Map<string, { at: number; v: unknown }>();

export function invalidateSettings(key?: SettingKey) {
  if (key) cache.delete(key);
  else cache.clear();
}

/** Reads a row directly (no cache). Undefined only when the row is absent; THROWS on DB or decrypt errors. */
export async function getSettingStrict<K extends SettingKey>(key: K): Promise<SettingMap[K] | undefined> {
  const row = await db.appSetting.findUnique({ where: { key } });
  return row ? (JSON.parse(decrypt(row.valueEnc)) as SettingMap[K]) : undefined;
}

/** Undefined when unset or unreadable. Never throws. On a read error the last good value is kept and failures are not cached. */
export async function getSetting<K extends SettingKey>(key: K): Promise<SettingMap[K] | undefined> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.v as SettingMap[K] | undefined;
  let v: SettingMap[K] | undefined;
  try {
    v = await getSettingStrict(key);
  } catch {
    return hit?.v as SettingMap[K] | undefined; // stale value or undefined; do not cache the failure
  }
  cache.set(key, { at: Date.now(), v });
  return v;
}

export async function setSetting<K extends SettingKey>(key: K, value: SettingMap[K], byUserId?: string | null): Promise<void> {
  const valueEnc = encrypt(JSON.stringify(value));
  await db.appSetting.upsert({
    where: { key },
    create: { key, valueEnc, updatedByUserId: byUserId ?? null },
    update: { valueEnc, updatedByUserId: byUserId ?? null },
  });
  invalidateSettings(key);
}

export async function deleteSetting(key: SettingKey): Promise<void> {
  await db.appSetting.deleteMany({ where: { key } });
  invalidateSettings(key);
}

export const mask = (s: string | undefined | null) => (s ? `••••${s.slice(-4)}` : null);

/** Safe for the client: secrets reduced to last 4 characters. */
export interface PublicSettings {
  methods: SettingMap["auth.methods"];
  google: { clientId: string | null; secretHint: string | null; fromEnv: boolean };
  signup: SettingMap["auth.signup"];
  email: { provider: "RESEND" | "NONE"; keyHint: string | null; from: string | null; fromEnv: boolean };
  setup: { completedAt: string | null; lastKnownOrigin: string | null };
  urlOverride: string | null;
  /** Origin pinned by the APP_URL environment variable (not a secret), or null when unset. */
  appUrlEnv: string | null;
}

export async function getPublicSettings(): Promise<PublicSettings> {
  const [m, g, s, e, setup, u] = await Promise.all([
    getSetting("auth.methods"),
    getSetting("auth.google"),
    getSetting("auth.signup"),
    getSetting("email.provider"),
    getSetting("app.setup"),
    getSetting("app.urlOverride"),
  ]);
  const envGoogle = !!(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  const envEmail = !!process.env.RESEND_API_KEY;
  return {
    methods: { ...DEFAULT_METHODS, ...m },
    google: {
      clientId: (envGoogle ? process.env.AUTH_GOOGLE_ID : g?.clientId) || null,
      secretHint: mask(envGoogle ? process.env.AUTH_GOOGLE_SECRET : g?.clientSecret),
      fromEnv: envGoogle,
    },
    signup: { ...DEFAULT_SIGNUP, ...s },
    email: {
      provider: envEmail ? "RESEND" : (e?.provider ?? "NONE"),
      keyHint: mask(envEmail ? process.env.RESEND_API_KEY : e?.apiKey),
      from: process.env.EMAIL_FROM || e?.from || null,
      fromEnv: envEmail,
    },
    setup: { completedAt: setup?.completedAt ?? null, lastKnownOrigin: setup?.lastKnownOrigin ?? null },
    urlOverride: u?.url ?? null,
    appUrlEnv: process.env.APP_URL?.trim() || null,
  };
}

/** Effective Google sign-in credentials (env wins). Server-only; never send to the client. */
export async function resolveGoogleCreds(): Promise<{ clientId: string; clientSecret: string } | null> {
  const id = process.env.AUTH_GOOGLE_ID;
  const sec = process.env.AUTH_GOOGLE_SECRET;
  if (id && sec) return { clientId: id, clientSecret: sec };
  const g = await getSetting("auth.google");
  return g?.clientId && g.clientSecret ? g : null;
}

/** Effective email provider (env wins). Server-only. */
export async function resolveEmailProvider(): Promise<{ apiKey: string; from: string } | null> {
  const from = process.env.EMAIL_FROM;
  const fallback = "AdPilot <onboarding@resend.dev>";
  if (process.env.RESEND_API_KEY) return { apiKey: process.env.RESEND_API_KEY, from: from || fallback };
  const e = await getSetting("email.provider");
  if (e?.provider === "RESEND" && e.apiKey) return { apiKey: e.apiKey, from: from || e.from || fallback };
  return null;
}
