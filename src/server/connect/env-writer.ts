"use server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { resetEnvCache } from "@/server/env";
import { isSafeValue, maskLast4, updateEnv } from "./env-file";

type P = "shopify" | "meta" | "google";

const ALLOW: Record<P, readonly string[]> = {
  shopify: ["SHOPIFY_API_KEY", "SHOPIFY_API_SECRET"],
  meta: ["META_APP_ID", "META_APP_SECRET"],
  google: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_LOGIN_CUSTOMER_ID"],
};

export type SaveResult = { ok: true; saved: Record<string, string> } | { ok: false; message: string };

/** Saves developer-app credentials to .env and applies them live. Never returns or logs values. */
export async function saveAppCredentials(platform: P, values: Record<string, string>): Promise<SaveResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, message: "Only an admin can save these." };
  if (process.env.NODE_ENV === "production")
    return { ok: false, message: "On a server, set these in your hosting environment." };
  const allowed = ALLOW[platform];
  if (!allowed) return { ok: false, message: "Unknown platform." };

  const clean: Record<string, string> = {};
  for (const [k, raw] of Object.entries(values ?? {})) {
    if (!allowed.includes(k)) return { ok: false, message: "That setting cannot be saved here." };
    const v = String(raw ?? "").trim();
    if (!v) continue;
    if (!isSafeValue(v)) return { ok: false, message: "Values must be a single line with no quotes. Please copy and paste them again." };
    clean[k] = v;
  }
  if (!Object.keys(clean).length) return { ok: false, message: "Nothing to save." };

  try {
    const file = path.join(process.cwd(), ".env");
    let text = "";
    try { text = await fs.readFile(file, "utf8"); } catch { /* new file */ }
    const backup = `${file}.backup`;
    try { await fs.access(backup); } catch { if (text) await fs.writeFile(backup, text, "utf8"); }
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, updateEnv(text, clean), "utf8");
    await fs.rename(tmp, file);
    for (const [k, v] of Object.entries(clean)) process.env[k] = v;
    resetEnvCache();
  } catch {
    console.error("[connect] could not write .env");
    return { ok: false, message: "We could not save this on your computer. Check that the .env file is not read-only." };
  }
  return { ok: true, saved: Object.fromEntries(Object.entries(clean).map(([k, v]) => [k, maskLast4(v)])) };
}
