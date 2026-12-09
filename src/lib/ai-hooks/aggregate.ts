import { computeConfidence, type Confidence } from "./confidence";
import { OTHER } from "./dimensions";

export interface AdPerf {
  adId: string;
  creativeId: string;
  platform: "META" | "GOOGLE";
  spend: number;
  revenue: number;
}

export interface RankedRow {
  value: string;
  roas: number | null;
  adsCount: number;
  spend: number;
  revenue: number;
  /** 0..1 of the spend behind tagged ads in this dimension. */
  spendShare: number;
  confidence: Confidence;
}

export interface DimensionTable {
  key: string;
  label: string;
  rows: RankedRow[];
  taggedAds: number;
  totalSpend: number;
}

/**
 * Ranks the values of one dimension. tags: creativeId -> value. Ads whose creative has no tag are left out.
 * Order: ROAS high to low (rows with no ROAS last), "Other" always last.
 */
export function rankDimension(key: string, label: string, ads: AdPerf[], tags: Map<string, string>): DimensionTable {
  const groups = new Map<string, { ads: Set<string>; spend: number; revenue: number }>();
  let total = 0;
  let tagged = 0;
  for (const a of ads) {
    const v = tags.get(a.creativeId);
    if (!v) continue;
    tagged++;
    total += a.spend;
    const g = groups.get(v) ?? { ads: new Set<string>(), spend: 0, revenue: 0 };
    g.ads.add(a.adId);
    g.spend += a.spend;
    g.revenue += a.revenue;
    groups.set(v, g);
  }
  const rows: RankedRow[] = [...groups.entries()].map(([value, g]) => {
    const share = total > 0 ? g.spend / total : 0;
    return {
      value,
      roas: g.spend > 0 ? g.revenue / g.spend : null,
      adsCount: g.ads.size,
      spend: g.spend,
      revenue: g.revenue,
      spendShare: share,
      confidence: computeConfidence(g.ads.size, share),
    };
  });
  rows.sort((a, b) => {
    if ((a.value === OTHER) !== (b.value === OTHER)) return a.value === OTHER ? 1 : -1;
    return (b.roas ?? -1) - (a.roas ?? -1) || b.spend - a.spend || a.value.localeCompare(b.value);
  });
  return { key, label, rows, taggedAds: tagged, totalSpend: total };
}
