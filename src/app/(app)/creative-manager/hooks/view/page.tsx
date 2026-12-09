import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClass } from "@/components/ui/button";
import { parseDateRange } from "@/lib/data/date-range";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { listSlots } from "@/server/hooks/store";
import { ensureDemoHooks } from "@/server/hooks/demo";
import { hookAnalysis, sortRows, SORTS, type HookRow, type SortKey } from "@/server/hooks/analysis";
import { HookControls } from "@/components/creative-manager/hooks/analysis-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hook view | Creative Manager" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const MIN_IMPRESSIONS = 1000; // below this, click rate is too noisy to rank

const METRIC_LABEL: Record<SortKey, string> = { spend: "Spend", impressions: "Impressions", ctr: "Click rate", cpc: "Cost per click" };

function fmt(m: SortKey, v: number | null): string {
  if (v == null) return "n/a";
  if (m === "spend" || m === "cpc") return formatInr(v, m === "cpc" ? {} : { compact: true });
  if (m === "ctr") return `${(v * 100).toFixed(2)}%`;
  return formatNumberIndian(v);
}

function Bars({ title, rows, metric }: { title: string; rows: HookRow[]; metric: SortKey }) {
  const shown = rows.slice(0, 8);
  const max = Math.max(...shown.map((r) => r[metric] ?? 0), 0) || 1;
  return (
    <section aria-label={`${title}: ${METRIC_LABEL[metric]} by value`} className="rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mb-3 text-xs text-muted">{METRIC_LABEL[metric]}, best first{metric === "cpc" ? " (lower is better)" : ""}</p>
      <ol className="space-y-2">
        {shown.map((r) => {
          const v = r[metric];
          const pct = v == null ? 0 : Math.max(2, Math.round((v / max) * 100));
          return (
            <li key={r.key} className="text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate" title={r.value}>{r.value}</span>
                <span className="shrink-0 tabular-nums text-muted">{fmt(metric, v)}</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface2" aria-hidden><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>
              <span className="sr-only">{r.ads} ads</span>
            </li>
          );
        })}
      </ol>
      {rows.length > shown.length && <p className="mt-2 text-xs text-muted">Plus {rows.length - shown.length} more. See the full table in Hook Analysis.</p>}
    </section>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireOrgContext();
  await ensureDemoHooks(ctx.orgId);
  const range = parseDateRange({ get: (k) => one(sp[k]) ?? null });
  const slots = await listSlots(ctx.orgId);
  const slot = Number(one(sp.slot)) || 0;
  const sortRaw = one(sp.sort);
  const metric: SortKey = (SORTS as readonly string[]).includes(sortRaw ?? "") ? (sortRaw as SortKey) : "spend";
  const data = await hookAnalysis(ctx.orgId, range.from, range.to, { slot: slot || undefined, groupBy: "slot" });
  const header = <PageHeader title="Hook view" description="A quick visual summary of which hook values work best." />;
  if (data.rows.length === 0) {
    return (
      <div>{header}
        <EmptyState icon={BarChart3} title={slots.length === 0 ? "Set up your first hook" : "No hook data to show"}
          description={slots.length === 0 ? "Create a rule that reads a label from your ad names, then come back here." : "Either your ad names do not match your rules yet, or no matching ads had spend in this date range."}
          actions={<Link href="/creative-manager/hooks/rule-based" className={buttonClass("primary")}>Open hook rules</Link>} />
      </div>
    );
  }
  const bySlot = new Map<number, HookRow[]>();
  for (const r of data.rows) bySlot.set(r.slot, [...(bySlot.get(r.slot) ?? []), r]);
  const reliable = data.rows.filter((r) => r.impressions >= MIN_IMPRESSIONS && r.ctr != null);
  const ranked = [...reliable].sort((a, b) => (b.ctr ?? 0) - (a.ctr ?? 0));
  const top = ranked.slice(0, 3);
  const bottom = ranked.length > 3 ? ranked.slice(top.length).slice(-3).reverse() : []; // never repeats a value already in the best list
  const li = (r: HookRow) => `${r.slotName}: ${r.value} (${fmt("ctr", r.ctr)}, ${formatInr(r.spend, { compact: true })} spent)`;
  return (
    <div>{header}
      <div className="mb-4"><HookControls slots={slots.map((s) => ({ slot: s.slot, name: s.name }))} slot={slot} by="slot" sort={metric} showSort showGroup={false} /></div>
      {data.clickBasis === "all" && <p role="note" className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs">Link clicks are not synced yet, so click rate uses all clicks.</p>}
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <section aria-label="Best hooks by click rate" className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold text-success">Best click rate</h2>
          {top.length ? <ul className="mt-2 space-y-1 text-sm">{top.map((r) => <li key={r.key}>{li(r)}</li>)}</ul> : <p className="mt-2 text-sm text-muted">Not enough impressions yet (we need at least {MIN_IMPRESSIONS.toLocaleString("en-IN")} per value).</p>}
        </section>
        <section aria-label="Weakest hooks by click rate" className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold text-danger">Weakest click rate</h2>
          {bottom.length ? <ul className="mt-2 space-y-1 text-sm">{bottom.map((r) => <li key={r.key}>{li(r)}</li>)}</ul> : <p className="mt-2 text-sm text-muted">Needs more than three values with enough impressions (at least {MIN_IMPRESSIONS.toLocaleString("en-IN")} each) to compare.</p>}
        </section>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {[...bySlot.entries()].map(([s, rows]) => <Bars key={s} title={rows[0].slotName} rows={sortRows(rows, metric)} metric={metric} />)}
      </div>
      <p className="mt-3 text-xs text-muted">Click rate and cost per click use {data.clickBasis === "link" ? "link clicks" : "all clicks"}. Based on {data.adsWithData} of {data.totalAds} ads with spend in this range. Small differences on low spend are mostly noise.</p>
    </div>
  );
}
