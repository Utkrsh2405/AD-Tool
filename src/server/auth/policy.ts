import { db } from "@/server/db";
import { DEFAULT_SIGNUP, getSetting, type SettingMap } from "@/server/settings/store";

export function emailMatchesPolicy(email: string, p: SettingMap["auth.signup"]): boolean {
  const e = email.trim().toLowerCase();
  if (p.mode === "ANYONE") return true;
  if (p.mode === "OWNER_ONLY") return false;
  const domain = e.split("@")[1] ?? "";
  return p.emails.map((x) => x.toLowerCase()).includes(e) || p.domains.map((d) => d.toLowerCase().replace(/^@/, "")).includes(domain);
}

/**
 * Who may sign in: anyone who already has an account, plus new people the signup policy allows.
 * OWNER_ONLY means only existing users; ALLOWLIST adds listed emails/domains; ANYONE is open.
 */
export async function isSignInAllowed(email: string): Promise<{ allowed: boolean; exists: boolean }> {
  const e = email.trim().toLowerCase();
  if (!e) return { allowed: false, exists: false };
  const user = await db.user.findUnique({ where: { email: e }, select: { id: true } });
  if (user) return { allowed: true, exists: true };
  const policy = { ...DEFAULT_SIGNUP, ...(await getSetting("auth.signup")) };
  return { allowed: emailMatchesPolicy(e, policy), exists: false };
}
