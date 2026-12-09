"use server";
import { z } from "zod";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { normalizePhone, WA_TYPES } from "@/lib/integrations-hub/catalog";
import { updateHub } from "@/server/integrations-hub/store";
import type { ActionResult } from "@/server/integrations-hub/actions";

const schema = z.object({
  numbers: z.array(z.string().max(30)).max(5),
  optInAlerts: z.boolean(),
  optInDigests: z.boolean(),
  prefs: z.record(z.string(), z.boolean()),
});

/** Saves numbers, opt-in and per-type preferences. Nothing is sent: there is no WhatsApp provider connected. */
export async function saveWhatsappAction(raw: z.input<typeof schema>): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an admin can change WhatsApp settings." };
  const p = schema.safeParse(raw);
  if (!p.success) return { ok: false, error: "You can add up to 5 numbers." };
  const numbers: string[] = [];
  for (const n of p.data.numbers.map((x) => x.trim()).filter(Boolean)) {
    const norm = normalizePhone(n);
    if (!norm) return { ok: false, error: `"${n}" does not look like a phone number. Use 10 digits, or start with + and the country code.` };
    if (!numbers.includes(norm)) numbers.push(norm);
  }
  if ((p.data.optInAlerts || p.data.optInDigests) && numbers.length === 0) return { ok: false, error: "Add at least one number before turning this on." };
  const allowed = new Set<string>(WA_TYPES.map((t) => t.type));
  const prefs: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(p.data.prefs)) if (allowed.has(k)) prefs[k] = v;
  try {
    const { before, after } = await updateHub(ctx.orgId, (h) => {
      const on = p.data.optInAlerts || p.data.optInDigests;
      return { ...h, whatsapp: { numbers, optInAlerts: p.data.optInAlerts, optInDigests: p.data.optInDigests, prefs, optedInAt: on ? (h.whatsapp.optedInAt ?? new Date().toISOString()) : null } };
    });
    // Audit counts only, never full phone numbers.
    const brief = (w: typeof before.whatsapp) => ({ numbers: w.numbers.length, optInAlerts: w.optInAlerts, optInDigests: w.optInDigests, prefs: w.prefs });
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "settings.whatsapp", entity: "orgSettings", before: brief(before.whatsapp), after: brief(after.whatsapp) });
    return { ok: true, message: "Saved. Nothing will be sent until a WhatsApp provider is connected." };
  } catch {
    return { ok: false, error: "Could not save. Please try again." };
  }
}
