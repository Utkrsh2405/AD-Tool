"use server";
import { z } from "zod";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { SOON_TILE_IDS } from "@/lib/integrations-hub/catalog";
import { updateHub } from "./store";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

const input = z.object({ tile: z.string(), on: z.boolean() });

/** Notify-me toggle for a Soon tile. Any signed-in member may ask; it is stored per workspace. */
export async function setNotifyMeAction(raw: { tile: string; on: boolean }): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  const p = input.safeParse(raw);
  if (!p.success || !(SOON_TILE_IDS as string[]).includes(p.data.tile)) return { ok: false, error: "That integration is not on the list." };
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "Ask a marketer or admin to do this." };
  try {
    const { after } = await updateHub(ctx.orgId, (h) => {
      const notifyMe = { ...h.notifyMe };
      if (p.data.on) notifyMe[p.data.tile] = new Date().toISOString();
      else delete notifyMe[p.data.tile];
      return { ...h, notifyMe };
    });
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "integrations.notify_me", entity: "integration", entityId: p.data.tile, after: { on: p.data.on, total: Object.keys(after.notifyMe).length } });
    return { ok: true, message: p.data.on ? "Got it. We will tell you when this is ready." : "Okay, no reminder for this one." };
  } catch {
    return { ok: false, error: "Could not save. Please try again." };
  }
}
