export type Stage = "TOP" | "MID" | "BOTTOM" | "UNSET";
export interface FunnelMatch { nameContains?: string; objective?: string; category?: string; tag?: string }
export interface FunnelRuleLite { id: string; name: string; priority: number; isEnabled: boolean; match: FunnelMatch; stage: Stage }
export interface CampaignLite { id: string; name: string; objective: string | null; category: string; tags: string[]; funnelStage: Stage }

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** A rule matches when EVERY filled-in condition matches. A rule with no conditions never matches. */
export function ruleMatches(m: FunnelMatch, c: CampaignLite): boolean {
  const checks: boolean[] = [];
  if (norm(m.nameContains)) checks.push(norm(c.name).includes(norm(m.nameContains)));
  if (norm(m.objective)) checks.push(norm(c.objective) === norm(m.objective));
  if (norm(m.category)) checks.push(norm(c.category) === norm(m.category));
  if (norm(m.tag)) checks.push(c.tags.some((t) => norm(t) === norm(m.tag)));
  return checks.length > 0 && checks.every(Boolean);
}

/** First enabled rule (lowest priority number, then name) that matches wins. Null = no rule applies. */
export function classifyFunnel(rules: FunnelRuleLite[], c: CampaignLite): { stage: Stage; ruleId: string } | null {
  const ordered = [...rules].filter((r) => r.isEnabled).sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  for (const r of ordered) if (ruleMatches(r.match, c)) return { stage: r.stage, ruleId: r.id };
  return null;
}

export interface FunnelPreview {
  total: number;
  willChange: number;
  skippedManual: number;
  unmatched: number;
  byStage: Record<Stage, number>;
  changes: { id: string; name: string; from: Stage; to: Stage }[];
}

/** Dry run: what Apply would do. Campaigns in `manualIds` are never touched. */
export function previewFunnel(rules: FunnelRuleLite[], campaigns: CampaignLite[], manualIds: Set<string>): FunnelPreview {
  const p: FunnelPreview = { total: campaigns.length, willChange: 0, skippedManual: 0, unmatched: 0, byStage: { TOP: 0, MID: 0, BOTTOM: 0, UNSET: 0 }, changes: [] };
  for (const c of campaigns) {
    if (manualIds.has(c.id)) { p.skippedManual++; continue; }
    const r = classifyFunnel(rules, c);
    if (!r) { p.unmatched++; continue; }
    p.byStage[r.stage]++;
    if (r.stage !== c.funnelStage) { p.willChange++; p.changes.push({ id: c.id, name: c.name, from: c.funnelStage, to: r.stage }); }
  }
  return p;
}

export const STAGE_LABEL: Record<Stage, string> = { TOP: "Top (awareness)", MID: "Middle (consideration)", BOTTOM: "Bottom (purchase)", UNSET: "Not set" };
