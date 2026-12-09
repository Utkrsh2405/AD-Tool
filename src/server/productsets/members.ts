import { db } from "@/server/db";
import { evaluateTree, isGroup, validateTree, type Group, type ProductFacts, type Rule, type RuleTree } from "@/lib/productsets";
import { loadFacts, loadImages } from "./facts";

export { loadFacts };

const CHUNK = 1000;

function usesStatus(g: Group): boolean {
  return g.rules.some((n: Rule | Group) => (isGroup(n) ? usesStatus(n) : n.field === "status"));
}

/** Only ACTIVE products are eligible unless the rule tree explicitly filters on status. */
function eligible(tree: RuleTree, f: ProductFacts): boolean {
  return usesStatus(tree) || f.status === "ACTIVE";
}

function matchIds(tree: RuleTree, facts: ProductFacts[]): string[] {
  return facts.filter((f) => eligible(tree, f) && evaluateTree(tree, f)).map((f) => f.id);
}

type SetRow = { id: string; orgId: string; storeId: string | null; ruleTree: unknown };
type FactsCache = Map<string, Promise<ProductFacts[]>>;

function factsFor(set: SetRow, cache?: FactsCache): Promise<ProductFacts[]> {
  if (!cache) return loadFacts(set.orgId, undefined, { storeId: set.storeId });
  const key = set.storeId ?? "*";
  let p = cache.get(key);
  if (!p) cache.set(key, (p = loadFacts(set.orgId, undefined, { storeId: set.storeId })));
  return p;
}

export async function evaluateSet(
  setId: string,
  cache?: FactsCache,
): Promise<{ memberCount: number; added: number; removed: number; changed: boolean }> {
  const set = await db.productSet.findUnique({
    where: { id: setId },
    select: { id: true, orgId: true, storeId: true, ruleTree: true },
  });
  if (!set) throw new Error("Product set not found");
  const parsed = validateTree(set.ruleTree);
  if (!parsed.ok) throw new Error(`Invalid rules: ${parsed.error}`);

  const facts = await factsFor(set, cache);
  const next = new Set(matchIds(parsed.tree, facts));

  return db.$transaction(
    async (tx) => {
      const current = await tx.productSetMember.findMany({ where: { productSetId: setId }, select: { productId: true } });
      const cur = new Set(current.map((c) => c.productId));
      const toAdd = [...next].filter((id) => !cur.has(id));
      const toRemove = [...cur].filter((id) => !next.has(id));
      for (let i = 0; i < toAdd.length; i += CHUNK) {
        await tx.productSetMember.createMany({
          data: toAdd.slice(i, i + CHUNK).map((productId) => ({ productSetId: setId, productId })),
          skipDuplicates: true,
        });
      }
      for (let i = 0; i < toRemove.length; i += CHUNK) {
        await tx.productSetMember.deleteMany({ where: { productSetId: setId, productId: { in: toRemove.slice(i, i + CHUNK) } } });
      }
      await tx.productSet.update({ where: { id: setId }, data: { memberCount: next.size, lastEvaluatedAt: new Date() } });
      return { memberCount: next.size, added: toAdd.length, removed: toRemove.length, changed: toAdd.length + toRemove.length > 0 };
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}

export async function evaluateAllSets(orgId: string, opts: { onlyAutoRefresh?: boolean } = {}): Promise<{ changedSetIds: string[] }> {
  const sets = await db.productSet.findMany({
    where: { orgId, status: { in: ["ACTIVE", "ERROR"] }, ...(opts.onlyAutoRefresh ? { autoRefresh: true } : {}) },
    select: { id: true },
  });
  const cache: FactsCache = new Map(); // load the catalog once for all sets
  const changedSetIds: string[] = [];
  for (const s of sets) {
    try {
      const res = await evaluateSet(s.id, cache);
      if (res.changed) changedSetIds.push(s.id);
    } catch (e) {
      // One broken set must not block the others.
      console.error("evaluateSet failed", s.id, e instanceof Error ? e.message : "unknown error");
    }
  }
  return { changedSetIds };
}

const PREVIEW_TTL_MS = 30_000;
const previewCache = new Map<string, { at: number; facts: Promise<ProductFacts[]> }>();
/** Short-lived per-org facts cache so keystroke-driven previews do not rescan the catalog each time. */
function previewFacts(orgId: string): Promise<ProductFacts[]> {
  const now = Date.now();
  const hit = previewCache.get(orgId);
  if (hit && now - hit.at < PREVIEW_TTL_MS) return hit.facts;
  if (previewCache.size > 200) previewCache.clear();
  const facts = loadFacts(orgId);
  facts.catch(() => previewCache.delete(orgId));
  previewCache.set(orgId, { at: now, facts });
  return facts;
}

export async function previewRuleTree(
  orgId: string,
  tree: RuleTree,
  limit = 8,
): Promise<{ count: number; total: number; sample: { id: string; title: string; imageUrl: string | null; price: number; inStockPct: number }[] }> {
  const facts = await previewFacts(orgId);
  const active = facts.filter((f) => f.status === "ACTIVE");
  const hits = facts.filter((f) => eligible(tree, f) && evaluateTree(tree, f));
  const top = [...hits].sort((a, b) => b.units30d - a.units30d).slice(0, Math.max(0, limit));
  const images = await loadImages(orgId, top.map((t) => t.id));
  return {
    count: hits.length,
    total: active.length,
    sample: top.map((t) => ({ id: t.id, title: t.title, imageUrl: images.get(t.id) ?? null, price: t.minPrice, inStockPct: Math.round(t.inStockPct) })),
  };
}
