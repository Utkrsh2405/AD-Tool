import type { MetaCampaignSpec } from "@/lib/campaigns/types";

/**
 * Plain-English checks for the advanced Meta options. Pure: no network.
 * validateMetaAdvanced -> blocking problems only (wired into the draft save/publish path).
 * validateMetaSpec -> { errors, warnings } for the UI to show both.
 */
export interface MetaValidation { errors: string[]; warnings: string[] }

/** Meta rejects budgets below this; conversion campaigns realistically need more. Rupees per day. */
export const META_HARD_MIN_DAILY_INR = 50;
export const META_RECOMMENDED_MIN_DAILY_INR = 200;

export function validateMetaSpec(spec: MetaCampaignSpec): MetaValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const a = spec.advanced;
  const b = spec.budget;

  if (b.type === "DAILY" && b.amount < META_HARD_MIN_DAILY_INR)
    errors.push(`Daily budget below Meta's minimum. Meta will not accept less than about Rs ${META_HARD_MIN_DAILY_INR} a day; raise it.`);
  else if (b.type === "DAILY" && b.amount < META_RECOMMENDED_MIN_DAILY_INR)
    warnings.push(`A daily budget under Rs ${META_RECOMMENDED_MIN_DAILY_INR} may give Meta too little data to find buyers. Rs ${META_RECOMMENDED_MIN_DAILY_INR}+ works better.`);
  if (b.type === "LIFETIME" && !spec.endTime) errors.push("A lifetime budget needs an end date. Pick when the campaign should stop.");

  if (a) {
    if (a.schedule?.length) {
      if (b.type !== "LIFETIME") errors.push("Dayparting needs a lifetime budget. Dayparting means showing ads only at set hours; Meta only allows it with a lifetime budget. Switch the budget to lifetime or remove the schedule.");
      for (const w of a.schedule) {
        if (!w.days.length) errors.push("Each ad schedule window needs at least one day.");
        if (w.startMinute % 60 || w.endMinute % 60) errors.push("Ad schedule times must be on the hour (for example 9:00 to 21:00).");
        if (w.startMinute < 0 || w.endMinute > 1440 || w.endMinute <= w.startMinute) errors.push("An ad schedule window must end after it starts (between 12 AM and 12 AM).");
      }
    }
    const bid = a.bid;
    if (bid) {
      const cap = bid.capInr ?? spec.bidAmount;
      if ((bid.strategy === "COST_CAP" || bid.strategy === "BID_CAP") && !(cap && cap > 0))
        errors.push(bid.strategy === "COST_CAP" ? "Cost cap needs an amount: the most you are happy to pay for one purchase." : "Bid cap needs an amount: the most you will bid per auction.");
      if (cap && cap > b.amount && b.type === "DAILY") warnings.push("Your cap is higher than your daily budget, so it will not limit anything. Lower the cap or raise the budget.");
      const roas = bid.roasFloor ?? spec.targetRoas;
      if (bid.strategy === "ROAS_FLOOR") {
        if (!(roas && roas > 0)) errors.push("Minimum ROAS needs a number (for example 2 means Rs 2 back for every Rs 1 spent).");
        else if (roas > 20) warnings.push("A minimum return above 20x is unlikely to get any spend.");
        if (a.optimizationGoal && a.optimizationGoal !== "VALUE") errors.push("Minimum ROAS only works when optimising for purchase value. Change the goal to Value or pick another bid style.");
      }
    }
    if (a.optimizationGoal === "VALUE" && !a.conversionEvent && spec.kind === "CATALOG_SALES") warnings.push("Pick the purchase event so Meta knows which sales to count.");
    if (a.attributionWindow && a.attributionWindow.click === 1 && a.attributionWindow.view === 0)
      warnings.push("A 1-day click-only window counts fewer sales, so results may look worse than they are.");
    const overlap = (a.includeAudienceIds ?? []).filter((id) => a.excludeAudienceIds?.includes(id));
    if (overlap.length) errors.push("The same audience is both included and excluded. Remove it from one list.");
    if ((a.includeAudienceIds?.length ?? 0) > 0 && a.advantagePlusAudience) warnings.push("Advantage+ audience treats your chosen audiences as hints, not limits. Turn it off for strict targeting.");
    if (a.placements) {
      const n = (a.placements.facebook?.length ?? 0) + (a.placements.instagram?.length ?? 0) + (a.placements.audienceNetwork?.length ?? 0) + (a.placements.messenger?.length ?? 0);
      if (n === 0) errors.push("Pick at least one place for your ads to show, or leave placements on automatic.");
      else if (n < 3) warnings.push("Showing in very few places can raise your cost per sale. Automatic placements usually perform best.");
      if (spec.kind === "ADVANTAGE_PLUS_SHOPPING") warnings.push("Advantage+ shopping campaigns choose their own placements, so your selection will be ignored.");
    }
    if (a.dynamicCreative && spec.kind === "CATALOG_SALES") errors.push("Dynamic creative cannot be combined with catalog ads. Turn one off.");
    if (a.dynamicCreative && spec.creatives.length < 2) warnings.push("Dynamic creative works best with 2 or more images and several headlines.");
    if (a.frequencyCap && a.optimizationGoal !== "REACH") warnings.push("A frequency cap only applies to Reach campaigns; it will be ignored.");
    if (a.urlTags && /\s/.test(a.urlTags.trim())) errors.push("Tracking tags (URL tags) cannot contain spaces. Use key=value pairs joined with &.");
    const cats = (a.specialAdCategories ?? []).filter((c) => c !== "NONE");
    if (cats.length) warnings.push("Special ad categories limit targeting: no age, gender, pin code or Lookalike targeting is allowed. Meta will override those settings.");
    if ((a.regions?.length || a.cities?.length) && spec.audience.countries.some((c) => c !== "IN")) warnings.push("Regions and cities are Indian; other countries in your audience will be dropped.");
    if (a.interests && a.interests.length > 25) errors.push("Too many interests. Meta allows a limited number; keep it to 25 or fewer.");
  }
  return { errors, warnings };
}

/** Lookalike seed pre-check text, reusable by the UI before a call to Meta. */
export function validateLookalikeSeedSize(matched: number | undefined, min = 100): string | null {
  if (matched === undefined) return "We could not read the size of this list yet. Try again in a few hours.";
  return matched < min ? `Lookalike seed too small: only ${matched} people matched, Meta needs at least ${min}. Add more customers.` : null;
}

/** Blocking problems only. */
export function validateMetaAdvanced(spec: MetaCampaignSpec): string[] {
  return validateMetaSpec(spec).errors;
}
