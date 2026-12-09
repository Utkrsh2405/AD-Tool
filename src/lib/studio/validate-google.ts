import type { GoogleCampaignSpec } from "@/lib/campaigns/types";
import { checkRsaLimits, dedupeKeywords, keywordProblem, normalizeKeywordText } from "@/connectors/google/studio/helpers";

const isUrl = (u?: string) => !!u && /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u);
const inRange = (n: number | undefined, lo: number, hi: number) => n === undefined || (Number.isFinite(n) && n >= lo && n <= hi);

/** Plain-English problems with the advanced Google options (searchAdvanced / pmaxAdvanced / shoppingAdvanced). Empty = fine. */
export function validateGoogleAdvanced(spec: GoogleCampaignSpec): string[] {
  const out: string[] = [];
  const s = spec.searchAdvanced;
  if (s) {
    if (!s.name?.trim()) out.push("Give your search campaign a name.");
    if (!(s.budgetDailyInr > 0)) out.push("Set a daily budget above Rs 0.");
    if (!isUrl(s.finalUrl)) out.push("The website address must start with http:// or https:// and be a full address.");
    if (!s.groups?.length) out.push("Add at least one keyword group. A group is a set of related searches that share one ad.");
    if (!s.locations?.includeIds?.length) out.push("Choose where your ads can show (India is the default).");
    if (!s.languageIds?.length) out.push("Choose at least one language (English and Hindi are the defaults).");
    if (s.network && !s.network.searchNetwork) out.push("Google Search must stay on. It is where people type their searches.");
    if (s.network?.displayNetwork) out.push("Showing ads on the Display network in a Search campaign usually wastes money. We suggest turning it off.");
    if (s.startDate && s.endDate && s.endDate < s.startDate) out.push("The end date is before the start date.");
    const b = s.bidding;
    if (b) {
      if (b.strategy === "TARGET_CPA" && !(b.targetCpaInr > 0)) out.push("Target cost per sale needs a rupee amount above 0.");
      if (b.strategy === "TARGET_ROAS" && !(b.targetRoas > 0)) out.push("Target return on ad spend needs a number above 0 (for example 4 means Rs 4 back for every Rs 1).");
      if (b.strategy === "MANUAL_CPC" && b.enhanced) out.push("Enhanced manual bidding is being retired by Google. Pick Maximize conversions or Maximize clicks instead.");
    }
    const seen = new Map<string, string>();
    s.groups?.forEach((g, gi) => {
      const label = g.name?.trim() || `Group ${gi + 1}`;
      if (!g.name?.trim()) out.push(`Group ${gi + 1} needs a name.`);
      if (!g.keywords?.length) out.push(`${label}: add at least one keyword.`);
      const { dropped } = dedupeKeywords(g.keywords ?? []);
      dropped.forEach((d) => out.push(`${label}: ${d}`));
      (g.keywords ?? []).forEach((k) => {
        const t = normalizeKeywordText(k.text);
        const prev = seen.get(`${k.matchType}|${t}`);
        if (prev && prev !== label) out.push(`"${t}" is in both "${prev}" and "${label}". Keep it in one group so your own ads do not compete.`);
        seen.set(`${k.matchType}|${t}`, label);
        if (k.maxCpcInr !== undefined && !(k.maxCpcInr > 0)) out.push(`${label}: a keyword bid must be above Rs 0.`);
      });
      if ((g.keywords?.length ?? 0) > 30) out.push(`${label} has more than 30 keywords. Smaller groups (5 to 20) get better matching ads.`);
      if (g.rsa) checkRsaLimits(g.rsa).forEach((p) => out.push(`${label}: ${p}`));
      if (g.rsa?.finalUrl && !isUrl(g.rsa.finalUrl)) out.push(`${label}: the ad's website address is not valid.`);
    });
    (s.negatives?.campaign ?? []).forEach((n) => { const p = keywordProblem(normalizeKeywordText(n.text)); if (p) out.push(`Blocked word: ${p}`); });
    const as = s.assets;
    if (as) {
      if (as.sitelinks?.length === 1) out.push("Add at least 2 sitelinks (extra links under your ad), or none.");
      if ((as.sitelinks?.length ?? 0) > 6) out.push("Use at most 6 sitelinks.");
      as.sitelinks?.forEach((x, i) => {
        if (!x.text || x.text.length > 25) out.push(`Sitelink ${i + 1}: link text must be 1 to 25 characters.`);
        if ((x.description1?.length ?? 0) > 35 || (x.description2?.length ?? 0) > 35) out.push(`Sitelink ${i + 1}: each description line can be at most 35 characters.`);
        if (!isUrl(x.finalUrl)) out.push(`Sitelink ${i + 1}: add a valid website address.`);
      });
      as.callouts?.forEach((c, i) => { if (c.length > 25 || !c.trim()) out.push(`Callout ${i + 1} must be 1 to 25 characters (for example "Free shipping").`); });
      as.structuredSnippets?.forEach((x, i) => {
        if (x.values.length < 3 || x.values.length > 10) out.push(`Snippet ${i + 1}: give 3 to 10 values.`);
        if (x.values.some((v) => v.length > 25)) out.push(`Snippet ${i + 1}: each value can be at most 25 characters.`);
      });
      if (as.prices && (as.prices.length < 3 || as.prices.length > 8)) out.push("Price extras need 3 to 8 items.");
      as.prices?.forEach((p, i) => { if (!(p.priceInr > 0)) out.push(`Price item ${i + 1} needs a price above Rs 0.`); if (p.header.length > 25) out.push(`Price item ${i + 1}: header can be at most 25 characters.`); });
      as.promotions?.forEach((p, i) => {
        if (!p.promotionTarget || p.promotionTarget.length > 20) out.push(`Offer ${i + 1}: what the offer is for must be 1 to 20 characters.`);
        if (!p.discountPercent && !p.discountAmountInr) out.push(`Offer ${i + 1}: add a percent or rupee discount.`);
        if (p.discountPercent && !inRange(p.discountPercent, 1, 100)) out.push(`Offer ${i + 1}: percent off must be between 1 and 100.`);
      });
      if (as.call && !/^\+?[\d\s-]{8,15}$/.test(as.call.phoneNumber)) out.push("The phone number for the call button looks wrong.");
    }
    s.schedule?.forEach((w, i) => {
      if (!(Number.isInteger(w.startHour) && Number.isInteger(w.endHour) && w.startHour >= 0 && w.endHour <= 24 && w.startHour < w.endHour)) out.push(`Time window ${i + 1}: the start hour must be before the end hour (0 to 24).`);
      if (!inRange(w.bidAdjustmentPct, -90, 900)) out.push(`Time window ${i + 1}: bid change must be between -90% and +900%.`);
    });
    for (const [k, v] of Object.entries(s.devices ?? {})) if (!inRange(v as number | undefined, -100, 900)) out.push(`Device bid change for ${k.replace("Pct", "")} must be between -100% and +900%.`);
    if (s.devices && [s.devices.mobilePct, s.devices.desktopPct, s.devices.tabletPct].filter((v) => v === -100).length === 3) out.push("You turned off all devices, so nobody would see your ads.");
    s.locations?.radius?.forEach((r, i) => { if (!(r.radiusKm >= 1 && r.radiusKm <= 800)) out.push(`Radius ${i + 1} must be between 1 and 800 km.`); });
  }
  const p = spec.pmaxAdvanced;
  if (p) {
    if ((p.searchThemes?.length ?? 0) > 25) out.push("Use at most 25 search themes.");
    p.searchThemes?.forEach((t) => { if (t.length > 80) out.push(`Search theme "${t.slice(0, 20)}..." is too long (80 characters max).`); });
    if (p.newCustomerBidding?.onlyNewCustomers && !(p.newCustomerBidding.valueInr && p.newCustomerBidding.valueInr > 0)) out.push("To focus on new customers, enter what a new customer is worth in rupees.");
  }
  const lg = [...(p?.listingGroupFilters ?? []), ...(spec.shoppingAdvanced?.listingGroupFilters ?? [])];
  lg.forEach((f) => { if (!f.value.trim()) out.push("A product filter is missing its value."); });
  if (spec.shoppingAdvanced && spec.kind === "SHOPPING" && !spec.merchantCenterId) out.push("Shopping campaigns need a linked Merchant Center account.");
  return out;
}
