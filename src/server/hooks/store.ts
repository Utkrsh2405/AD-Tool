import { db } from "@/server/db";
import { toRule, validateRule, parseHook, MAX_SLOTS, type HookRule, type HookAd } from "@/lib/hooks/parse";

export interface SlotView { slot: number; name: string; rule: HookRule | null; isEnabled: boolean }

export async function listSlots(orgId: string): Promise<SlotView[]> {
  const rows = await db.hookSlot.findMany({ where: { orgId }, orderBy: { slot: "asc" } });
  return rows.map((r) => ({ slot: r.slot, name: r.name, rule: toRule(r.config), isEnabled: r.isEnabled }));
}

interface OrgAd extends HookAd { id: string; externalId: string; adAccountId: string }

/** Every ad of the org, with its campaign's "key:value" tags when asked. */
export async function loadOrgAds(orgId: string, withTags: boolean, take = 20000): Promise<OrgAd[]> {
  const ads = await db.ad.findMany({
    where: { adSet: { campaign: { adAccount: { orgId } } } },
    select: {
      id: true, externalId: true, name: true,
      adSet: { select: { campaign: { select: { adAccountId: true, tagLinks: withTags ? { select: { tag: { select: { name: true } } } } : false } } } },
    },
    take,
  });
  return ads.map((a) => {
    const c = a.adSet.campaign as unknown as { adAccountId: string; tagLinks?: { tag: { name: string } }[] };
    return { id: a.id, externalId: a.externalId, name: a.name, adAccountId: c.adAccountId, tags: c.tagLinks?.map((l) => l.tag.name) ?? [] };
  });
}

export async function sampleAds(orgId: string, n = 10): Promise<HookAd[]> {
  const ads = await db.ad.findMany({
    where: { adSet: { campaign: { adAccount: { orgId } } } }, select: { name: true, adSet: { select: { campaign: { select: { tagLinks: { select: { tag: { select: { name: true } } } } } } } } },
    take: n, orderBy: { name: "asc" },
  });
  return ads.map((a) => ({ name: a.name, tags: a.adSet.campaign.tagLinks.map((l) => l.tag.name) }));
}

/** Number of ads that currently carry a rule-based value, per slot. */
export async function slotMatchCounts(orgId: string): Promise<Record<number, number>> {
  const g = await db.adHook.groupBy({ by: ["slot"], where: { orgId, source: "RULE" }, _count: { _all: true } });
  return Object.fromEntries(g.map((x) => [x.slot, x._count._all]));
}

export async function adCount(orgId: string): Promise<number> {
  return db.ad.count({ where: { adSet: { campaign: { adAccount: { orgId } } } } });
}

export type SaveSlotResult = { ok: true } | { ok: false; error: string };

export async function saveSlot(orgId: string, input: { slot: number; name: string; rule: HookRule; isEnabled: boolean }): Promise<SaveSlotResult> {
  if (!Number.isInteger(input.slot) || input.slot < 1 || input.slot > MAX_SLOTS) return { ok: false, error: `Slots are numbered 1 to ${MAX_SLOTS}.` };
  const name = input.name.trim();
  if (!name) return { ok: false, error: "Give this hook a name." };
  if (name.length > 60) return { ok: false, error: "The name is too long (60 characters max)." };
  const err = validateRule(input.rule);
  if (err) return { ok: false, error: err };
  const dupe = await db.hookSlot.findFirst({ where: { orgId, name: { equals: name, mode: "insensitive" }, NOT: { slot: input.slot } } });
  if (dupe) return { ok: false, error: "Another hook already uses that name." };
  const source = input.rule.kind === "tag" ? "CUSTOM_TAG" : "ADNAME_PARSE";
  const config = JSON.parse(JSON.stringify(input.rule));
  await db.hookSlot.upsert({
    where: { orgId_slot: { orgId, slot: input.slot } },
    create: { orgId, slot: input.slot, name, source, config, isEnabled: input.isEnabled },
    update: { name, source, config, isEnabled: input.isEnabled },
  });
  return { ok: true };
}

export async function deleteSlot(orgId: string, slot: number) {
  await db.$transaction([
    db.adHook.deleteMany({ where: { orgId, slot, source: "RULE" } }),
    db.hookSlot.deleteMany({ where: { orgId, slot } }),
  ]);
}

export interface ApplyResult { slotsApplied: number; adsChecked: number; hooksWritten: number; perSlot: { slot: number; name: string; matched: number }[] }

/** Recomputes RULE hooks for every enabled slot. Idempotent: running twice gives the same rows. AI hooks are never touched. */
export async function applyRules(orgId: string): Promise<ApplyResult> {
  const slots = (await listSlots(orgId)).filter((s) => s.isEnabled && s.rule && !validateRule(s.rule));
  const ads = await loadOrgAds(orgId, slots.some((s) => s.rule?.kind === "tag"));
  const perSlot: ApplyResult["perSlot"] = [];
  let written = 0;
  const ops = [db.adHook.deleteMany({ where: { orgId, source: "RULE", slot: { notIn: slots.map((s) => s.slot) } } })];
  for (const s of slots) {
    const data = [];
    for (const a of ads) {
      const v = parseHook(s.rule as HookRule, a);
      if (v) data.push({ orgId, adId: a.id, slot: s.slot, value: v, source: "RULE" as const });
    }
    perSlot.push({ slot: s.slot, name: s.name, matched: data.length });
    written += data.length;
    ops.push(db.adHook.deleteMany({ where: { orgId, slot: s.slot, source: "RULE" } }));
    for (let i = 0; i < data.length; i += 1000) ops.push(db.adHook.createMany({ data: data.slice(i, i + 1000), skipDuplicates: true }) as never);
  }
  await db.$transaction(ops);
  return { slotsApplied: slots.length, adsChecked: ads.length, hooksWritten: written, perSlot };
}
