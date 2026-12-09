import { db } from "@/server/db";
import { evaluateTree, isGroup, validateTree, type Group, type ProductFacts, type Rule, type RuleTree } from "@/lib/productsets";
import { loadFacts } from "@/server/productsets/facts";
import { maxLenFor, type TitlePlatform } from "@/lib/catalog-manager/titles/constraints";

function usesStatus(g: Group): boolean {
  return g.rules.some((n: Rule | Group) => (isGroup(n) ? usesStatus(n) : n.field === "status"));
}

/** Same eligibility as product sets: ACTIVE products unless the rule filters on status itself. */
export function matchingIds(tree: RuleTree | null, facts: ProductFacts[]): string[] {
  return facts.filter((f) => (tree ? (usesStatus(tree) || f.status === "ACTIVE") && evaluateTree(tree, f) : f.status === "ACTIVE")).map((f) => f.id);
}

export function parseRule(raw: unknown): RuleTree | null {
  const v = validateTree(raw);
  return v.ok ? v.tree : null;
}

export interface GroupRow {
  id: string;
  name: string;
  platforms: TitlePlatform[];
  isEnabled: boolean;
  status: string;
  productCount: number;
  publishedCount: number;
  maxLen: number;
  ruleOk: boolean;
}

export async function listGroups(orgId: string): Promise<GroupRow[]> {
  const [groups, facts, titled] = await Promise.all([
    db.feedAssetGroup.findMany({ where: { orgId }, orderBy: { name: "asc" } }),
    loadFacts(orgId),
    db.productOverride.findMany({ where: { orgId, field: "TITLE", source: "AI_TITLE" }, select: { productId: true } }),
  ]);
  const titledSet = new Set(titled.map((t) => t.productId));
  return groups.map((g) => {
    const tree = parseRule(g.rule);
    const ids = tree ? matchingIds(tree, facts) : [];
    const platforms = g.platforms.filter((p): p is TitlePlatform => p === "GOOGLE" || p === "META");
    return {
      id: g.id,
      name: g.name,
      platforms,
      isEnabled: g.isEnabled,
      status: g.status,
      productCount: ids.length,
      publishedCount: ids.filter((i) => titledSet.has(i)).length,
      maxLen: maxLenFor(platforms),
      ruleOk: Boolean(tree),
    };
  });
}

/** Product ids for a group (or every active product when groupId is null). */
export async function productIdsForGroup(orgId: string, groupId: string | null): Promise<{ ids: string[]; platforms: TitlePlatform[] } | null> {
  const facts = await loadFacts(orgId);
  if (!groupId) return { ids: matchingIds(null, facts), platforms: ["GOOGLE", "META"] };
  const g = await db.feedAssetGroup.findFirst({ where: { id: groupId, orgId } });
  if (!g) return null;
  const tree = parseRule(g.rule);
  if (!tree) return null;
  return { ids: matchingIds(tree, facts), platforms: g.platforms.filter((p): p is TitlePlatform => p === "GOOGLE" || p === "META") };
}
