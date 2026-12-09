/** Plain-English sentence for a PRODUCT / CREATIVE / AD rule. Pure. */
import { ENTITY_LABELS, describeCondition } from "./catalogues";
import type { EntityRuleDraft } from "./entity-templates";

export function describeEntityAction(d: Pick<EntityRuleDraft, "entityType" | "actionType">): string {
  if (d.actionType === "NOTIFY_ONLY") return "just alert me";
  if (d.entityType === "PRODUCT") return d.actionType === "PAUSE" ? "keep it out of ads" : "put it back into ads";
  return "pause it";
}

export function describeEntityRule(d: EntityRuleDraft): string {
  const noun = ENTITY_LABELS[d.entityType].singular;
  const conds = d.conditions.map((c) => describeCondition(d.entityType, c)).join(" and ");
  let s = `When a ${noun}: ${conds || "(add a condition)"}, ${describeEntityAction(d)}.`;
  const p = d.settings.protectRevenue;
  if (d.entityType === "PRODUCT" && d.actionType === "PAUSE" && p) s += ` Never if it earned at least ₹${p.value.toLocaleString("en-IN")} in ${p.windowDays} days.`;
  return s;
}
