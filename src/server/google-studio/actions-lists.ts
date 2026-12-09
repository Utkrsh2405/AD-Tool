"use server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { createSharedNegativeList } from "@/connectors/google/studio";
import { logAudit } from "../audit";
import { db } from "../db";
import { friendly, NEED_EDITOR, resolveGoogle } from "./context";
import { dedupeKeywords } from "./pure";
import type { ActionResult, KeywordListView } from "./types";

const item = z.object({ text: z.string().trim().min(1).max(80), matchType: z.enum(["BROAD", "PHRASE", "EXACT"]) });
const input = z.object({ id: z.string().optional(), name: z.string().trim().min(1, "Give the list a name").max(80), kind: z.enum(["GROUPS", "NEGATIVES"]), items: z.array(item).max(5000) });

const view = (r: { id: string; name: string; kind: string; items: unknown; externalId: string | null; simulated: boolean; updatedAt: Date }): KeywordListView => ({
  id: r.id, name: r.name, kind: r.kind as "GROUPS" | "NEGATIVES", items: Array.isArray(r.items) ? (r.items as KeywordListView["items"]) : [],
  externalId: r.externalId, simulated: r.simulated, updatedAt: r.updatedAt.toISOString(),
});

export async function listKeywordListsAction(): Promise<KeywordListView[]> {
  const g = await resolveGoogle();
  const rows = await db.keywordList.findMany({ where: { orgId: g.org.orgId, platform: "GOOGLE" }, orderBy: { updatedAt: "desc" }, take: 200 });
  return rows.filter((r) => Array.isArray(r.items)).map(view);
}

export async function saveKeywordListAction(raw: unknown): Promise<ActionResult<{ list: KeywordListView; removedDuplicates: number }>> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the list and try again." };
  const { kept, removed } = dedupeKeywords(p.data.items.map((i) => ({ ...i, text: i.text.toLowerCase() })));
  const data = { name: p.data.name, kind: p.data.kind, items: kept as unknown as Prisma.InputJsonValue };
  let row;
  if (p.data.id) {
    const cur = await db.keywordList.findFirst({ where: { id: p.data.id, orgId: g.org.orgId } });
    if (!cur) return { ok: false, error: "That list was not found." };
    row = await db.keywordList.update({ where: { id: cur.id }, data });
  } else {
    row = await db.keywordList.create({ data: { ...data, orgId: g.org.orgId, platform: "GOOGLE", simulated: g.state.demo } });
  }
  // Saving locally never touches Google. Pushing a shared negative list is a separate, confirmed step.
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.studio.keyword_list.save", entity: "KeywordList", entityId: row.id, after: { name: row.name, count: kept.length } });
  return { ok: true, list: view(row), removedDuplicates: removed };
}

export async function deleteKeywordListAction(id: string): Promise<ActionResult> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  const n = await db.keywordList.deleteMany({ where: { id, orgId: g.org.orgId } });
  if (!n.count) return { ok: false, error: "That list was not found." };
  await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.studio.keyword_list.delete", entity: "KeywordList", entityId: id });
  return { ok: true };
}

/** Sends a saved negative list to Google as a shared list (call only after the user confirmed in the preview dialog). */
export async function pushNegativeListAction(id: string): Promise<ActionResult<{ externalId: string; simulated: boolean }>> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  if (!g.state.connected || !g.ctx) return { ok: false, error: "Connect your Google Ads account first." };
  const row = await db.keywordList.findFirst({ where: { id, orgId: g.org.orgId, kind: "NEGATIVES" } });
  if (!row || !Array.isArray(row.items)) return { ok: false, error: "Only negative lists can be sent to Google." };
  const items = row.items as KeywordListView["items"];
  if (!items.length) return { ok: false, error: "Add at least one keyword first." };
  try {
    let externalId: string;
    if (g.state.demo) externalId = `demo-sharedset-${row.id.slice(-8)}`;
    else externalId = (await createSharedNegativeList(g.ctx, { name: row.name, keywords: items })).sharedSetId;
    await db.keywordList.update({ where: { id: row.id }, data: { externalId } });
    await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "google.shared_negative_list.create", entity: "KeywordList", entityId: row.id, after: { externalId, count: items.length, simulated: g.state.demo } });
    return { ok: true, externalId, simulated: g.state.demo };
  } catch (e) { return { ok: false, error: friendly(e) }; }
}

/** Starter data for the demo account's empty library. */
export async function seedSampleListsAction(): Promise<ActionResult> {
  const g = await resolveGoogle();
  if (!g.state.canWrite) return { ok: false, error: NEED_EDITOR };
  const have = await db.keywordList.count({ where: { orgId: g.org.orgId, platform: "GOOGLE" } });
  if (have) return { ok: true };
  const mk = (t: string[], m: "BROAD" | "PHRASE" | "EXACT") => t.map((text) => ({ text, matchType: m }));
  await db.keywordList.createMany({
    data: [
      { orgId: g.org.orgId, platform: "GOOGLE", kind: "NEGATIVES", name: "Common time-wasters", items: [...mk(["free", "jobs", "diy", "wholesale"], "BROAD"), ...mk(["second hand"], "PHRASE")], simulated: true },
      { orgId: g.org.orgId, platform: "GOOGLE", kind: "GROUPS", name: "Shoes: core terms", items: [...mk(["running shoes"], "PHRASE"), ...mk(["trail running shoes"], "EXACT"), ...mk(["buy sports shoes online"], "BROAD")], simulated: true },
    ],
  });
  return { ok: true };
}
