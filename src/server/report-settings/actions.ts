"use server";
import { z } from "zod";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { DISPLAY_CURRENCIES, validateReportCurrency } from "@/lib/integrations-hub/currency";
import { updateHub } from "@/server/integrations-hub/store";
import type { ActionResult } from "@/server/integrations-hub/actions";

const schema = z.object({
  currency: z.enum(DISPLAY_CURRENCIES),
  inrPerUnit: z.number().finite().nullable(),
  rateDate: z.string().nullable(),
});

export async function saveReportCurrencyAction(raw: z.input<typeof schema>): Promise<ActionResult> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only an admin can change the report currency." };
  const p = schema.safeParse(raw);
  if (!p.success) return { ok: false, error: "Pick one of the listed currencies and enter a number for the rate." };
  const today = new Date().toISOString().slice(0, 10);
  const next = p.data.currency === "INR" ? { currency: "INR" as const, inrPerUnit: null, rateDate: null } : p.data;
  const bad = validateReportCurrency(next, today);
  if (bad) return { ok: false, error: bad };
  try {
    const { before, after } = await updateHub(ctx.orgId, (h) => ({ ...h, reportCurrency: next as typeof h.reportCurrency }));
    await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "settings.report_currency", entity: "orgSettings", before: before.reportCurrency, after: after.reportCurrency });
    return { ok: true, message: next.currency === "INR" ? "Saved. Reports show rupees." : `Saved ${next.currency} at your rate. Report screens still show rupees for now.` };
  } catch {
    return { ok: false, error: "Could not save. Please try again." };
  }
}
