"use server";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { saveSlot, deleteSlot, applyRules, type ApplyResult } from "./store";
import type { HookRule } from "@/lib/hooks/parse";

type R<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const DENIED = { ok: false as const, error: "You need Marketer access to change hook rules." };

export async function saveHookSlotAction(input: { slot: number; name: string; rule: HookRule; isEnabled: boolean }): Promise<R> {
  try {
    const ctx = await requireOrgContext();
    if (!hasRole(ctx.role, "MARKETER")) return DENIED;
    const r = await saveSlot(ctx.orgId, input);
    if (!r.ok) return r;
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "hooks.slot.saved", entity: "HookSlot", entityId: String(input.slot), after: JSON.parse(JSON.stringify({ name: input.name, rule: input.rule, enabled: input.isEnabled })) });
    revalidatePath("/creative-manager/hooks", "layout");
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not save this hook. Please try again." };
  }
}

export async function deleteHookSlotAction(slot: number): Promise<R> {
  try {
    const ctx = await requireOrgContext();
    if (!hasRole(ctx.role, "MARKETER")) return DENIED;
    await deleteSlot(ctx.orgId, slot);
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "hooks.slot.deleted", entity: "HookSlot", entityId: String(slot) });
    revalidatePath("/creative-manager/hooks", "layout");
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not delete this hook. Please try again." };
  }
}

/** Writes hook values onto your ads inside AdPilot only. Nothing is changed in Meta or Google. */
export async function applyHookRulesAction(): Promise<R<{ result: ApplyResult }>> {
  try {
    const ctx = await requireOrgContext();
    if (!hasRole(ctx.role, "MARKETER")) return DENIED;
    const result = await applyRules(ctx.orgId);
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "hooks.rules.applied", entity: "AdHook", after: JSON.parse(JSON.stringify(result)) });
    revalidatePath("/creative-manager/hooks", "layout");
    return { ok: true, result };
  } catch {
    return { ok: false, error: "Could not apply the rules. Please try again." };
  }
}
