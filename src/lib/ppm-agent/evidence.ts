/** PPM Agent: evidence rows, deterministic sample, and validation that every figure quoted matches the rows given. Pure, no db. */

export type PpmAction = "PUSH" | "PAUSE" | "WATCH";
export interface EvidenceRow { id: string; name: string; spend: number; revenue: number; orders: number; roas: number | null }
export interface PpmItem { id: string; action: PpmAction; reason: string }
export interface VerifiedItem extends PpmItem { name: string; spend: number; revenue: number; orders: number; roas: number | null }

export const MAX_EVIDENCE_ROWS = 25;

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.51, Math.abs(b) * 0.01);

/** Numbers written in text, ignoring thousands commas. "Rs 12,400" -> 12400. */
export function numbersIn(text: string): number[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((s) => Number(s.replace(/,/g, ""))).filter((n) => Number.isFinite(n));
}

/** True when every number in the reason matches one of the product's own figures (spend, revenue, orders, ROAS). */
export function reasonMatchesEvidence(reason: string, row: EvidenceRow): boolean {
  const allowed = [row.spend, row.revenue, row.orders, row.roas ?? NaN].filter((n) => Number.isFinite(n));
  return numbersIn(reason).every((n) => allowed.some((a) => close(n, a) || (a === row.roas && Math.abs(n - a) <= 0.06)));
}

/** Keeps items for known products only, with figures taken from the rows (never from the model). Drops any whose reason quotes a wrong number. */
export function verifyItems(rows: EvidenceRow[], items: PpmItem[]): { items: VerifiedItem[]; dropped: number } {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const seen = new Set<string>();
  const out: VerifiedItem[] = [];
  let dropped = 0;
  for (const it of items) {
    const row = byId.get(it.id);
    const reason = it.reason.replace(/\s+/g, " ").trim().slice(0, 300);
    if (!row || seen.has(it.id) || !reason || !reasonMatchesEvidence(reason, row)) { dropped++; continue; }
    seen.add(it.id);
    out.push({ id: it.id, action: it.action, reason, name: row.name, spend: row.spend, revenue: row.revenue, orders: row.orders, roas: row.roas });
  }
  return { items: out, dropped };
}

const r1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** Rule-based suggestions. Their numbers come straight from the rows, so they always verify. */
export function sampleItems(rows: EvidenceRow[], breakEvenRoas = 2): PpmItem[] {
  const items: PpmItem[] = [];
  for (const r of rows) {
    if (r.spend <= 0) continue;
    const roas = r.roas ?? 0;
    if (roas >= breakEvenRoas * 1.5 && r.orders >= 3) items.push({ id: r.id, action: "PUSH", reason: `Earns ${r1(roas)} rupees back per rupee spent across ${r.orders} orders. Worth more budget.` });
    else if (roas < breakEvenRoas / 2 && r.spend >= 500) items.push({ id: r.id, action: "PAUSE", reason: `Earns only ${r1(roas)} back per rupee spent, with ${r.orders} orders so far. Consider pausing.` });
    else if (r.orders === 0 && r.spend >= 500) items.push({ id: r.id, action: "PAUSE", reason: `Spent ${Math.round(r.spend)} with 0 orders. Consider pausing.` });
  }
  return items.slice(0, 10);
}
