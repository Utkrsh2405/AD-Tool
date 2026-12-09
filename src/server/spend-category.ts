import type { Platform, SpendCategory } from "@prisma/client";
import { db } from "./db";
import { buildSafeRegex, safeTest } from "./safe-regex";

type Matcher = { platform: Platform | null; test: (name: string) => boolean; category: SpendCategory };

function buildMatcher(pattern: string, isRegex: boolean): ((name: string) => boolean) | null {
  if (isRegex) {
    const built = buildSafeRegex(pattern);
    if (!built.ok) return null; // invalid or unsafe user regex: skip rule
    const re = built.re;
    return (n) => safeTest(re, n);
  }
  const needle = pattern.toLowerCase();
  return (n) => n.toLowerCase().includes(needle);
}

/** Loads the org's enabled rules once; returns a sync classifier (first match by priority wins). */
export async function loadCategoryClassifier(
  orgId: string,
): Promise<(campaignName: string, platform: Platform) => SpendCategory> {
  const rules = await db.spendCategoryRule.findMany({
    where: { orgId, isEnabled: true },
    orderBy: [{ priority: "asc" }, { id: "asc" }],
  });
  const matchers: Matcher[] = [];
  for (const r of rules) {
    const test = buildMatcher(r.pattern, r.isRegex);
    if (test) matchers.push({ platform: r.platform, test, category: r.category });
  }
  return (name, platform) =>
    matchers.find((m) => (m.platform === null || m.platform === platform) && m.test(name))?.category ?? "UNCATEGORIZED";
}
