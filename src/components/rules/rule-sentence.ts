import type { RuleDraft } from "@/server/rules/templates";
import type { RuleCondition } from "@/server/rules/conditions";

export const METRIC_LABEL: Record<string, string> = {
  spend: "spend", roas: "ROAS", cpa: "cost per purchase", ctr: "CTR", purchases: "purchases", impressions: "impressions", frequency: "frequency",
};
const MONEY = new Set(["spend", "cpa"]);

export function describeCondition(c: RuleCondition): string {
  const consecutive = c.window.startsWith("consecutive_") || c.consecutive === true;
  const days = Number.parseInt(c.window.replace("consecutive_", ""), 10) || 1;
  const v = MONEY.has(c.metric) ? `₹${c.value.toLocaleString("en-IN")}` : String(c.value);
  const when = consecutive ? `for ${days} day${days > 1 ? "s" : ""} in a row` : `over the last ${days} day${days > 1 ? "s" : ""}`;
  return `${METRIC_LABEL[c.metric] ?? c.metric} is ${c.op.startsWith(">") ? "above" : "below"} ${v} ${when}`;
}

export function describeAction(d: Pick<RuleDraft, "actionType" | "actionValue">): string {
  switch (d.actionType) {
    case "PAUSE": return "pause it";
    case "ENABLE": return "turn it back on";
    case "NOTIFY_ONLY": return "just notify me";
    case "BUDGET_INCREASE_PCT": return `raise its daily budget by ${d.actionValue ?? "?"}%`;
    case "BUDGET_DECREASE_PCT": return `lower its daily budget by ${d.actionValue ?? "?"}%`;
    default: return "set its budget";
  }
}

export function describeRule(d: RuleDraft): string {
  const lvl = d.scope.level === "CAMPAIGN" ? "campaign" : "ad set";
  const plat = d.platform === "META" ? "Meta " : d.platform === "GOOGLE" ? "Google " : "";
  return `When ${!plat && lvl[0] === "a" ? "an" : "a"} ${plat}${lvl} ${d.conditions.map(describeCondition).join(" and ")}, ${describeAction(d)}.`;
}
