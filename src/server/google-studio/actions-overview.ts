"use server";
import { listMerchantProducts, listUserLists } from "@/connectors/google/studio";
import type { GoogleUserListItem, MerchantProductItem } from "@/lib/studio/google-contract";
import { db } from "../db";
import { demoMerchantItems, demoUserLists, hashStr } from "./demo-data";
import { friendly, resolveGoogle } from "./context";
import type { OverviewData } from "./types";

const TYPE_LABEL: Record<string, string> = { SEARCH: "Search", PERFORMANCE_MAX: "Performance Max", SHOPPING: "Shopping", DISPLAY: "Display", VIDEO: "YouTube", DEMAND_GEN: "Demand Gen" };

export async function overviewAction(): Promise<OverviewData> {
  const g = await resolveGoogle();
  const out: OverviewData = { state: g.state, campaignsByType: [], merchant: null, lists: [], searchTerms: [], drafts: [] };
  if (!g.state.connected || !g.state.adAccountId) return out;
  const camps = await db.campaign.findMany({ where: { adAccountId: g.state.adAccountId, platform: "GOOGLE" }, select: { channelType: true, objective: true, status: true }, take: 500 });
  const by = new Map<string, { count: number; active: number; paused: number }>();
  for (const c of camps) {
    const key = TYPE_LABEL[c.channelType ?? ""] ?? TYPE_LABEL[c.objective ?? ""] ?? c.channelType ?? "Other";
    const e = by.get(key) ?? { count: 0, active: 0, paused: 0 };
    e.count++; if (c.status === "ACTIVE") e.active++; if (c.status === "PAUSED") e.paused++;
    by.set(key, e);
  }
  out.campaignsByType = [...by.entries()].map(([type, v]) => ({ type, ...v }));
  const drafts = await db.campaignDraft.findMany({ where: { orgId: g.org.orgId, platforms: { has: "GOOGLE" }, status: { in: ["DRAFT", "READY", "FAILED"] }, template: null }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, name: true, status: true } });
  out.drafts = drafts;

  const merchantItems = async (): Promise<{ items: MerchantProductItem[]; error?: string }> => {
    if (!g.merchant) return { items: [] };
    if (g.state.demo) return { items: demoMerchantItems() };
    try { return { items: (await listMerchantProducts(g.merchant, { limit: 100 })).items }; } catch (e) { return { items: [], error: friendly(e) }; }
  };
  const lists = async (): Promise<GoogleUserListItem[]> => {
    if (g.state.demo) return demoUserLists();
    try { return g.ctx ? await listUserLists(g.ctx) : []; } catch { return []; }
  };
  const [m, l] = await Promise.all([merchantItems(), lists()]);
  if (g.merchant) {
    const n = (s: string) => m.items.filter((i) => i.status === s).length;
    out.merchant = { items: m.items, approved: n("APPROVED"), pending: n("PENDING"), disapproved: n("DISAPPROVED"), error: m.error, simulated: g.state.demo };
  }
  out.lists = l;
  if (g.state.demo) {
    const terms: [string, "winner" | "waste"][] = [["running shoes for men", "winner"], ["trail shoes under 3000", "winner"], ["free running shoes", "waste"], ["shoe repair near me", "waste"]];
    out.searchTerms = terms.map(([term, kind]) => {
      const h = hashStr(term);
      return { term, kind, clicks: 20 + (h % 300), spendInr: 400 + (h % 9000), note: kind === "winner" ? "Brings sales. Consider adding it as an exact keyword." : "Spends money without sales. Consider adding it as a negative." };
    });
  }
  return out;
}
