/** Pure helpers for the Media Mix view. Observational only: platform-reported figures, no causal claims. */

export interface MixRow { key: string; label: string; spend: number; revenue: number; purchases: number }
export interface MixShare extends MixRow {
  spendSharePct: number;
  revenueSharePct: number;
  roas: number | null;
  /** Share of reported sales divided by share of spend. Above 1 means the channel reports more sales than its spend share. */
  index: number | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function computeMixShares(rows: MixRow[]): MixShare[] {
  const clean = rows.map((r) => ({ ...r, spend: Math.max(0, r.spend || 0), revenue: Math.max(0, r.revenue || 0), purchases: Math.max(0, r.purchases || 0) }));
  const ts = clean.reduce((a, r) => a + r.spend, 0);
  const tr = clean.reduce((a, r) => a + r.revenue, 0);
  return clean
    .map((r) => {
      const ss = ts > 0 ? (r.spend / ts) * 100 : 0;
      const rs = tr > 0 ? (r.revenue / tr) * 100 : 0;
      return { ...r, spendSharePct: r1(ss), revenueSharePct: r1(rs), roas: r.spend > 0 ? Math.round((r.revenue / r.spend) * 100) / 100 : null, index: ss > 0 && tr > 0 ? Math.round((rs / ss) * 100) / 100 : null };
    })
    .sort((a, b) => b.spend - a.spend);
}

export const MIX_DISCLAIMER = "These figures are what each ad platform reports for its own ads. They show where money went and what each platform claims, not what caused sales. Platforms can claim the same sale, so totals may overlap.";
