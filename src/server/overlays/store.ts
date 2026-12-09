/**
 * Overlay credits and runs. Stored in the org config JSON (namespace "overlays") through mutateOrgConfig, whose row lock
 * makes the balance check and the debit one atomic step, so credits can never be overspent by two clicks at once.
 */
import { db } from "@/server/db";
import { mutateOrgConfig } from "@/server/org-settings";
import {
  MAX_RUN_PRODUCTS, debit, newLedger, planProducts, textFor, templateById,
  type Ledger, type ManifestRow, type OverlaySpec, type Position, type ProductFacts, type TemplateId, type Tone,
} from "@/lib/overlays/core";

export interface RunRecord {
  id: string; at: string; spec: OverlaySpec; credits: number;
  /** [productId, overlay text] pairs. Title and image are looked up again when the file is downloaded. */
  items: [string, string][];
  skippedNoImage: number; skippedNotEligible: number;
}
interface Stored { ledger?: Ledger; runs?: RunRecord[] }
const MAX_RUNS = 10;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function readStored(raw: Record<string, unknown>): Stored { return isObj(raw.overlays) ? (raw.overlays as Stored) : {}; }

export async function loadOverlayState(orgId: string): Promise<{ ledger: Ledger; runs: RunRecord[] }> {
  const row = await db.orgSettings.findUnique({ where: { orgId }, select: { config: true } });
  const s = readStored(isObj(row?.config) ? (row!.config as Record<string, unknown>) : {});
  return { ledger: s.ledger ?? newLedger(new Date(0).toISOString()), runs: s.runs ?? [] };
}

export async function loadFacts(orgId: string, limit = 2000): Promise<ProductFacts[]> {
  const rows = await db.product.findMany({
    where: { store: { orgId }, status: "ACTIVE" },
    select: { id: true, title: true, imageUrl: true, minPrice: true, compareAtMax: true, totalInventory: true },
    orderBy: { updatedAtShop: "desc" }, take: limit,
  });
  return rows.map((r) => ({ id: r.id, title: r.title, imageUrl: r.imageUrl, minPrice: Number(r.minPrice), compareAtMax: r.compareAtMax == null ? null : Number(r.compareAtMax), totalInventory: r.totalInventory }));
}

export type GenerateResult = { ok: true; run: RunRecord; balance: number } | { ok: false; error: string };

/** Plans, checks the balance and debits in one locked step. Writes a run record. Never overspends. */
export async function createRun(orgId: string, spec: OverlaySpec, facts: ProductFacts[]): Promise<GenerateResult> {
  const plan = planProducts(spec, facts);
  if (plan.rows.length === 0) return { ok: false, error: "No products qualify for this overlay (they need an image and, for sale or price tags, a discount)." };
  if (plan.rows.length > MAX_RUN_PRODUCTS) plan.rows.length = MAX_RUN_PRODUCTS;
  const now = new Date().toISOString();
  const id = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return mutateOrgConfig<GenerateResult>(orgId, (raw) => {
    const s = readStored(raw);
    const ledger = s.ledger ?? newLedger(now);
    const credits = plan.rows.length;
    const next = debit(ledger, credits, `Overlay run: ${templateById(spec.template)?.label ?? spec.template}, ${credits} images`, id, now);
    if (!next) return { config: raw, result: { ok: false, error: `This run needs ${credits} credits and you have ${ledger.balance}. Pick fewer products or wait for more credits.` } };
    const run: RunRecord = { id, at: now, spec, credits, items: plan.rows.map((r) => [r.productId, r.overlayText]), skippedNoImage: plan.skippedNoImage, skippedNotEligible: plan.skippedNotEligible };
    const overlays: Stored = { ledger: next, runs: [run, ...(s.runs ?? [])].slice(0, MAX_RUNS) };
    return { config: { ...raw, overlays }, result: { ok: true, run, balance: next.balance } };
  });
}

/** Rebuilds a run's manifest rows from the saved items and today's product titles and images. */
export async function manifestFor(orgId: string, runId: string): Promise<{ rows: ManifestRow[]; run: RunRecord } | null> {
  const { runs } = await loadOverlayState(orgId);
  const run = runs.find((r) => r.id === runId);
  if (!run) return null;
  const prods = await db.product.findMany({ where: { store: { orgId }, id: { in: run.items.map((i) => i[0]) } }, select: { id: true, title: true, imageUrl: true } });
  const byId = new Map(prods.map((p) => [p.id, p]));
  const rows: ManifestRow[] = [];
  for (const [pid, text] of run.items) {
    const p = byId.get(pid);
    if (!p?.imageUrl) continue;
    rows.push({ productId: pid, title: p.title, imageUrl: p.imageUrl, overlayText: text, template: run.spec.template as TemplateId, position: run.spec.position as Position, tone: run.spec.tone as Tone });
  }
  return { rows, run };
}

export { textFor };
