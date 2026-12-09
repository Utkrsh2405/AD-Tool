"use server";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { mutateOrgConfig } from "@/server/org-settings";
import { encrypt } from "@/server/crypto/vault";
import { orgHasDemoData } from "@/server/demo/guard";
import { logAudit } from "@/server/audit";

type Res = { ok: boolean; message: string };

/** Saves pixel id, test event code and (encrypted) access token. Blank token keeps the one already saved. Nothing is sent anywhere. */
export async function saveCapiConfig(input: { pixelId: string; accessToken: string; testEventCode: string }): Promise<Res> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, message: "Only admins can change conversion settings." };
  const pixelId = input.pixelId.trim();
  if (pixelId && !/^\d{8,20}$/.test(pixelId)) return { ok: false, message: "A pixel ID is 8 to 20 digits, for example 123456789012345." };
  const code = input.testEventCode.trim();
  if (code && !/^TEST[A-Za-z0-9]{1,20}$/.test(code)) return { ok: false, message: "A test event code looks like TEST12345. Copy it from Meta Events Manager." };
  const token = input.accessToken.trim();
  if (token && (token.length < 20 || /\s/.test(token))) return { ok: false, message: "That access token looks too short or has spaces. Paste it exactly as Meta shows it." };
  let tokenEnc: string | undefined;
  try { if (token) tokenEnc = encrypt(token); } catch { return { ok: false, message: "Secure storage is not set up on this server, so the token was not saved." }; }
  await mutateOrgConfig(ctx.orgId, (raw) => {
    const prev = (raw.omniCapi ?? {}) as Record<string, unknown>;
    return { config: { ...raw, omniCapi: { ...prev, pixelId, testEventCode: code, ...(tokenEnc ? { tokenEnc } : {}) } }, result: null };
  });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "omni.capi.config", entity: "OrgSettings", after: { pixelId, hasToken: !!tokenEnc, testEventCode: code } });
  revalidatePath("/omni-analytics/capi");
  return { ok: true, message: "Saved. The token is stored encrypted and never shown again." };
}

/** Simulated only. Never calls Meta. Allowed on demo data; otherwise refused with a reason. */
export async function sendTestEvent(): Promise<Res> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, message: "You need marketer access to send a test event." };
  if (!(await orgHasDemoData(ctx.orgId))) return { ok: false, message: "Live sending to Meta is not switched on yet, so no test event was sent." };
  await db.omniEventLog.create({ data: { orgId: ctx.orgId, kind: "CAPI_EVENT", simulated: true, payloadSummary: { event: "Purchase (test)", note: "Simulated on demo data. Nothing was sent to Meta." } } });
  revalidatePath("/omni-analytics/capi");
  return { ok: true, message: "Simulated test event recorded. Nothing was sent to Meta." };
}
