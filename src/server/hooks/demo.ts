import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";
import { saveSlot, applyRules } from "./store";
import type { HookRule } from "@/lib/hooks/parse";

/** Demo ads are named "<Ad set name> - Creative A/B". These starter rules read that convention. */
const DEMO_SLOTS: { slot: number; name: string; rule: HookRule }[] = [
  { slot: 1, name: "Creative variant", rule: { kind: "delimiter", delimiter: " - ", index: -1 } },
  { slot: 2, name: "Audience type", rule: { kind: "regex", pattern: "(?<audience>Broad|Lookalike|Interest|Retarget[a-z]*|Visitors|Cart|Checkout|Dynamic|Festive)" } },
];

/** Lazily seeds starter hook rules for demo workspaces (only when none exist) and applies them. Safe on every page load. */
export async function ensureDemoHooks(orgId: string): Promise<void> {
  try {
    if ((await db.hookSlot.count({ where: { orgId } })) > 0) return;
    // Someone already managed hooks here (e.g. deleted them all): respect that, do not bring the starters back.
    if (await db.auditLog.count({ where: { orgId, action: { startsWith: "hooks.slot." } } }) > 0) return;
    if (!(await orgHasDemoData(orgId))) return;
    for (const s of DEMO_SLOTS) await saveSlot(orgId, { ...s, isEnabled: true });
    await applyRules(orgId);
  } catch (e) {
    console.error("[hooks] demo seed failed", e instanceof Error ? e.message : e);
  }
}
