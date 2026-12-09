"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ChevronDown, ChevronRight, Copy, ExternalLink, Megaphone } from "lucide-react";
import type { AdsetListRow, CampaignListResult, ListRow } from "@/server/campaign-manager/campaigns/query";
import type { ListQuery } from "@/server/campaign-manager/campaigns/metrics";
import { changeEntityAction, bulkSetStatusAction, duplicateEntitiesAction, loadAdsetsAction } from "@/app/(app)/campaigns/actions";
import { DataTable } from "@/components/data/data-table";
import type { DataColumn, SortState } from "@/components/data/types";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Switch } from "@/components/ui/switch";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { formatInr } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { EntityChange, EntityLevel } from "@/lib/campaigns/types";
import { InlineNumber } from "./inline-edit";
import { PlatformIcon } from "./platform-icon";
import { BUCKET, CampaignFilters, objectiveLabel } from "./campaign-filters";

type Platform = "META" | "GOOGLE";
type Item = { kind: "c"; c: ListRow } | { kind: "a"; a: AdsetListRow; parent: ListRow };
type AdsetState = { state: "loading" } | { state: "error"; error: string } | { state: "ok"; rows: AdsetListRow[] };
interface Target { platform: Platform; level: EntityLevel; externalId: string; name: string }
interface Confirm { target: Target; change: EntityChange; before: number | null; after: number; reason: string; optimistic: () => void; rollback: () => void }
interface Resume { names: string[]; daily: number; go: () => void }

const cKey = (r: ListRow) => `c:${r.platform}:${r.externalId}`;
const itemKey = (i: Item) => (i.kind === "c" ? cKey(i.c) : `a:${i.parent.platform}:${i.a.externalId}`);
const PLATFORMS: { id: string; label: string }[] = [{ id: "", label: "All" }, { id: "META", label: "Meta" }, { id: "GOOGLE", label: "Google" }];
const CART_NOTE = "Add-to-cart events are not reported for this range, so this shows a dash.";

export function CampaignTable({ data, query, range, canEdit }: { data: CampaignListResult; query: ListQuery; range: { from: string; to: string }; canEdit: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [navPending, startNav] = useTransition();
  const [busy, startTransition] = useTransition();
  const [rows, setRows] = useState(data.rows);
  const [adsets, setAdsets] = useState<Record<string, AdsetState>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fresh server data (new range, filters, after a write) replaces local state; cached ad sets belong to the old range.
  useEffect(() => { setRows(data.rows); setAdsets({}); }, [data]);
  useEffect(() => { setSelected(new Set()); }, [data.rows]);

  const setParams = useCallback((patch: Record<string, string | null>, keepPage = false) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === "") next.delete(k); else next.set(k, v); }
    if (!keepPage && !("page" in patch)) next.delete("page");
    startNav(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  }, [sp, router, pathname]);

  const patchCampaign = useCallback((r: ListRow, p: Partial<ListRow>) => setRows((all) => all.map((x) => (cKey(x) === cKey(r) ? { ...x, ...p } : x))), []);
  const patchAdset = useCallback((parent: ListRow, extId: string, p: Partial<AdsetListRow>) =>
    setAdsets((m) => { const s = m[cKey(parent)]; return s?.state === "ok" ? { ...m, [cKey(parent)]: { state: "ok", rows: s.rows.map((x) => (x.externalId === extId ? { ...x, ...p } : x)) } } : m; }), []);

  /** Every write goes through the guarded server action (guards, approval, audit). Optimistic with rollback. */
  const run = useCallback(async (t: Target, change: EntityChange, optimistic: () => void, rollback: () => void, opts: { confirmed?: boolean; before?: number | null; undo?: () => void; label: string }) => {
    optimistic();
    const res = await changeEntityAction({ platform: t.platform, level: t.level, externalId: t.externalId, change, confirmedLargeIncrease: opts.confirmed });
    if (res.ok) {
      toast.success(opts.label, opts.undo ? { action: { label: "Undo", onClick: opts.undo } } : undefined);
    } else {
      rollback();
      if (res.needsConfirmation) setConfirm({ target: t, change, before: opts.before ?? null, after: change.dailyBudget ?? change.lifetimeBudget ?? 0, reason: res.needsConfirmation.reason, optimistic, rollback });
      else toast.error(res.error ?? "That change did not go through.");
    }
  }, []);

  const campaignTarget = (r: ListRow): Target => ({ platform: r.platform, level: "CAMPAIGN", externalId: r.externalId, name: r.name });
  const adsetTarget = (p: ListRow, a: AdsetListRow): Target => ({ platform: p.platform, level: "ADSET", externalId: a.externalId, name: a.name });

  const setCampaignStatus = useCallback((r: ListRow, to: "ACTIVE" | "PAUSED") => {
    const back = to === "ACTIVE" ? "PAUSED" : "ACTIVE";
    startTransition(() => void run(campaignTarget(r), { status: to }, () => patchCampaign(r, { status: to }), () => patchCampaign(r, { status: r.status }), {
      label: to === "ACTIVE" ? `"${r.name}" is now on.` : `"${r.name}" paused.`,
      undo: () => startTransition(() => void run(campaignTarget(r), { status: back }, () => patchCampaign(r, { status: back }), () => patchCampaign(r, { status: to }), { label: `Undone. "${r.name}" is ${back === "ACTIVE" ? "on" : "paused"} again.` })),
    }));
  }, [run, patchCampaign]);

  const setAdsetStatus = useCallback((p: ListRow, a: AdsetListRow, to: "ACTIVE" | "PAUSED") => {
    const back = to === "ACTIVE" ? "PAUSED" : "ACTIVE";
    startTransition(() => void run(adsetTarget(p, a), { status: to }, () => patchAdset(p, a.externalId, { status: to }), () => patchAdset(p, a.externalId, { status: a.status }), {
      label: to === "ACTIVE" ? `Ad set "${a.name}" is now on.` : `Ad set "${a.name}" paused.`,
      undo: () => startTransition(() => void run(adsetTarget(p, a), { status: back }, () => patchAdset(p, a.externalId, { status: back }), () => patchAdset(p, a.externalId, { status: to }), { label: `Undone. Ad set "${a.name}" is ${back === "ACTIVE" ? "on" : "paused"} again.` })),
    }));
  }, [run, patchAdset]);

  const editCampaignBudget = (r: ListRow, v: number) => {
    const mk = (n: number): EntityChange => (r.budgetType === "LIFETIME" ? { lifetimeBudget: n } : { dailyBudget: n });
    const old = r.budget;
    startTransition(() => void run(campaignTarget(r), mk(v), () => patchCampaign(r, { budget: v }), () => patchCampaign(r, { budget: old }), {
      before: old, label: `Budget for "${r.name}" is now ${formatInr(v)}.`,
      undo: old == null ? undefined : () => startTransition(() => void run(campaignTarget(r), mk(old), () => patchCampaign(r, { budget: old }), () => patchCampaign(r, { budget: v }), { label: `Undone. Budget is ${formatInr(old)} again.` })),
    }));
  };
  const editAdsetBudget = (p: ListRow, a: AdsetListRow, v: number) => {
    const old = a.budget;
    startTransition(() => void run(adsetTarget(p, a), { dailyBudget: v }, () => patchAdset(p, a.externalId, { budget: v }), () => patchAdset(p, a.externalId, { budget: old }), {
      before: old, label: `Budget for ad set "${a.name}" is now ${formatInr(v)}.`,
      undo: old == null ? undefined : () => startTransition(() => void run(adsetTarget(p, a), { dailyBudget: old }, () => patchAdset(p, a.externalId, { budget: old }), () => patchAdset(p, a.externalId, { budget: v }), { label: `Undone. Budget is ${formatInr(old)} again.` })),
    }));
  };
  const editTargetRoas = (r: ListRow, v: number) => {
    const old = r.targetRoas;
    startTransition(() => void run(campaignTarget(r), { targetRoas: v }, () => patchCampaign(r, { targetRoas: v }), () => patchCampaign(r, { targetRoas: old }), { label: `Target ROAS for "${r.name}" is now ${v}x.` }));
  };
  const duplicate = (r: ListRow) => startTransition(async () => {
    const res = await duplicateEntitiesAction([{ platform: r.platform, level: "CAMPAIGN", externalId: r.externalId }]);
    if (res.results.every((x) => x.ok)) { toast.success(`Copy of "${r.name}" created and left paused.`); router.refresh(); } else toast.error(res.results[0]?.error ?? "Couldn't duplicate.");
  });

  const loadAdsets = useCallback(async (r: ListRow) => {
    setAdsets((m) => ({ ...m, [cKey(r)]: { state: "loading" } }));
    const res = await loadAdsetsAction({ platform: r.platform, campaignExtId: r.externalId, from: range.from, to: range.to });
    setAdsets((m) => ({ ...m, [cKey(r)]: res.ok ? { state: "ok", rows: res.rows } : { state: "error", error: res.error } }));
  }, [range.from, range.to]);
  const toggleExpand = (r: ListRow) => {
    const k = cKey(r);
    setExpanded((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
    if (!expanded.has(k) && !adsets[k]) void loadAdsets(r);
  };
  // After a range change the cache was cleared: reload ad sets for rows that are still expanded.
  useEffect(() => { for (const r of data.rows) if (expanded.has(cKey(r))) void loadAdsets(r); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [data]);

  const items = useMemo<Item[]>(() => rows.flatMap((c): Item[] => {
    const out: Item[] = [{ kind: "c", c }];
    const s = adsets[cKey(c)];
    if (expanded.has(cKey(c)) && s?.state === "ok") for (const a of s.rows) out.push({ kind: "a", a, parent: c });
    return out;
  }), [rows, adsets, expanded]);

  const m = (i: Item) => (i.kind === "c" ? i.c.m : i.a.m);
  const columns = useMemo<DataColumn<Item>[]>(() => [
    {
      id: "status", header: "On", group: "Basics", accessor: (i) => (i.kind === "c" ? i.c.status : i.a.status),
      render: (i) => {
        const status = i.kind === "c" ? i.c.status : i.a.status, name = i.kind === "c" ? i.c.name : i.a.name, on = status === "ACTIVE";
        const ok = canEdit && (on || status === "PAUSED");
        return <Switch checked={on} disabled={!ok} label={`${on ? "Pause" : "Turn on"} ${i.kind === "a" ? "ad set " : ""}${name}`}
          onChange={(v) => {
            if (i.kind === "c") { if (v) setResume({ names: [i.c.name], daily: i.c.budgetType === "DAILY" ? i.c.budget ?? 0 : 0, go: () => setCampaignStatus(i.c, "ACTIVE") }); else setCampaignStatus(i.c, "PAUSED"); }
            else if (v) setResume({ names: [i.a.name], daily: i.a.budget ?? 0, go: () => setAdsetStatus(i.parent, i.a, "ACTIVE") });
            else setAdsetStatus(i.parent, i.a, "PAUSED");
          }} />;
      },
    },
    {
      id: "name", header: "Campaign", group: "Basics", className: "min-w-[240px]", accessor: (i) => (i.kind === "c" ? i.c.name : i.a.name),
      render: (i) => {
        if (i.kind === "a") {
          return <div className="flex items-center gap-2 pl-7 text-sm"><span aria-hidden className="text-muted">↳</span><span className="truncate" title={i.a.name}>{i.a.name}</span>{i.a.status !== "ACTIVE" && <Badge className="shrink-0">{i.a.status === "PAUSED" ? "Paused" : i.a.status.toLowerCase()}</Badge>}</div>;
        }
        const r = i.c, open = expanded.has(cKey(r)), st = adsets[cKey(r)];
        return (
          <div className="flex items-center gap-2">
            <Tooltip label={open ? "Hide ad sets" : "View ad sets"}>
              <button type="button" aria-expanded={open} aria-label={`${open ? "Hide" : "View"} ad sets of ${r.name}`} onClick={() => toggleExpand(r)} className="rounded p-1 text-muted hover:bg-surface2 hover:text-fg">
                {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
            </Tooltip>
            <PlatformIcon platform={r.platform} />
            <Link href={`/campaigns/${r.id}`} className="truncate font-medium hover:text-accent hover:underline" title={r.name}>{r.name}</Link>
            {r.status !== "ACTIVE" && <Badge className="shrink-0">{r.status === "PAUSED" ? "Paused" : r.status.toLowerCase()}</Badge>}
            {open && st?.state === "loading" && <span className="text-xs text-muted" role="status">Loading ad sets…</span>}
            {open && st?.state === "error" && <button type="button" className="text-xs text-danger hover:underline" onClick={() => void loadAdsets(r)}>Could not load ad sets. Retry</button>}
            {open && st?.state === "ok" && st.rows.length === 0 && <span className="text-xs text-muted">No ad sets synced</span>}
            <span className="ml-auto flex shrink-0 gap-0.5">
              <Tooltip label="Open details"><Link href={`/campaigns/${r.id}`} aria-label={`Open ${r.name}`} className="rounded p-1 text-muted hover:bg-surface2 hover:text-fg"><ExternalLink size={14} /></Link></Tooltip>
              {canEdit && <Tooltip label="Duplicate (paused)"><button type="button" aria-label={`Duplicate ${r.name}`} onClick={() => duplicate(r)} className="rounded p-1 text-muted hover:bg-surface2 hover:text-fg"><Copy size={14} /></button></Tooltip>}
            </span>
          </div>
        );
      },
    },
    { id: "type", header: "Type", group: "Basics", format: "badge", accessor: (i) => (i.kind === "c" ? BUCKET[i.c.bucket] ?? i.c.bucket : ""), render: (i) => (i.kind === "c" ? <Badge>{BUCKET[i.c.bucket] ?? i.c.bucket}</Badge> : null) },
    { id: "objective", header: "Objective", group: "Basics", defaultVisible: false, accessor: (i) => (i.kind === "c" && i.c.objective ? objectiveLabel(i.c.objective) : "") },
    { id: "owner", header: "Owner", group: "Basics", defaultVisible: false, sortable: false, accessor: (i) => (i.kind === "c" ? i.c.owners.join(", ") : "") },
    {
      id: "budget", header: "Budget", group: "Spend", align: "right", accessor: (i) => (i.kind === "c" ? i.c.budget : i.a.budget),
      render: (i) => i.kind === "c" ? (
        <div className="flex items-center justify-end gap-1">
          <InlineNumber label={`budget for ${i.c.name}`} prefix="₹" value={i.c.budget} disabled={!canEdit} onCommit={(v) => editCampaignBudget(i.c, v)} />
          <span className="text-xs text-muted">{i.c.budgetType === "LIFETIME" ? "total" : "/day"}</span>
        </div>
      ) : (
        <div className="flex items-center justify-end gap-1">
          <InlineNumber label={`budget for ad set ${i.a.name}`} prefix="₹" value={i.a.budget} disabled={!canEdit || i.parent.budgetLevel === "CAMPAIGN"} onCommit={(v) => editAdsetBudget(i.parent, i.a, v)} />
          <span className="text-xs text-muted">/day</span>
        </div>
      ),
    },
    {
      id: "targetRoas", header: "Target ROAS", group: "Spend", align: "right", defaultVisible: false, accessor: (i) => (i.kind === "c" ? i.c.targetRoas : null),
      render: (i) => (i.kind === "c" ? <InlineNumber label={`target ROAS for ${i.c.name}`} value={i.c.targetRoas} disabled={!canEdit} onCommit={(v) => editTargetRoas(i.c, v)} /> : null),
    },
    { id: "spend", header: "Spend", group: "Spend", format: "inr", compact: true, accessor: (i) => m(i).spend },
    { id: "impressions", header: "Impressions", group: "Reach", format: "number", accessor: (i) => m(i).impressions },
    { id: "ctr", header: "CTR", group: "Reach", format: "percent", accessor: (i) => m(i).ctr },
    { id: "frequency", header: "Frequency", group: "Reach", align: "right", accessor: (i) => { const f = m(i).frequency; return f == null ? null : Math.round(f * 100) / 100; }, render: (i) => { const f = m(i).frequency; return f == null ? "—" : f.toFixed(2); } },
    {
      id: "cartAdds", header: "Cart adds", group: "Sales", align: "right", format: "number", accessor: (i) => m(i).cartAdds,
      render: (i) => { const v = m(i).cartAdds; return v == null ? <Tooltip label={CART_NOTE}><span tabIndex={0} aria-label="No cart add data">—</span></Tooltip> : Math.round(v).toLocaleString("en-IN"); },
    },
    { id: "purchases", header: "Sales", group: "Sales", format: "number", accessor: (i) => Math.round(m(i).purchases) },
    { id: "cpa", header: "Cost per sale", group: "Sales", format: "inr", accessor: (i) => m(i).cpa },
    {
      id: "roas", header: "ROAS", group: "Sales", align: "right", format: "multiplier", accessor: (i) => m(i).roas,
      render: (i) => { const v = m(i).roas; return v == null ? "—" : <span className={cn("font-medium", v >= 2 ? "text-success" : v < 1 ? "text-danger" : "")}>{v.toFixed(2)}x</span>; },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [canEdit, expanded, adsets, setCampaignStatus, setAdsetStatus]);

  const t = data.totals;
  const totals = { spend: t.spend, impressions: t.impressions, ctr: t.ctr, frequency: t.frequency == null ? null : Math.round(t.frequency * 100) / 100, cartAdds: t.cartAdds, purchases: Math.round(t.purchases), cpa: t.cpa, roas: t.roas };
  const sort: SortState = { id: query.sort, desc: query.desc };
  const chosen = rows.filter((r) => selected.has(cKey(r)));
  const refs = chosen.map((r) => ({ platform: r.platform, level: "CAMPAIGN" as const, externalId: r.externalId }));

  function bulk(kind: "ACTIVE" | "PAUSED" | "DUP") {
    startTransition(async () => {
      const res = kind === "DUP" ? await duplicateEntitiesAction(refs) : await bulkSetStatusAction(refs, kind);
      const failed = res.results.filter((x) => !x.ok);
      if (kind !== "DUP") for (const r of chosen) if (!failed.some((x) => x.externalId === r.externalId)) patchCampaign(r, { status: kind });
      if (failed.length) { toast.error(`${failed.length} of ${res.results.length} did not work. ${failed[0]?.error ?? ""}`); return; }
      const n = chosen.length, prev = chosen, undoTo = kind === "ACTIVE" ? "PAUSED" : "ACTIVE";
      toast.success(kind === "DUP" ? `${n} cop${n > 1 ? "ies" : "y"} created, left paused.` : `${n} campaign${n > 1 ? "s" : ""} ${kind === "ACTIVE" ? "turned on" : "paused"}.`,
        kind === "DUP" ? undefined : { action: { label: "Undo", onClick: () => startTransition(async () => {
          await bulkSetStatusAction(prev.map((r) => ({ platform: r.platform, level: "CAMPAIGN" as const, externalId: r.externalId })), undoTo);
          for (const r of prev) patchCampaign(r, { status: undoTo });
          toast.info("Undone.");
        }) } });
      setSelected(new Set());
      if (kind === "DUP") router.refresh();
    });
  }

  if (!data.hasAny) {
    return <EmptyState icon={Megaphone} title="No campaigns yet" description="Create your first campaign in a few guided steps, or connect Meta or Google to pull in the ones you already run."
      actions={<>{canEdit && <Link href="/campaigns/new" className={buttonClass("primary")}>Create a campaign</Link>}<Link href="/settings/connections" className={buttonClass("secondary")}>Connect an ad account</Link></>} />;
  }

  const tabItems = [
    { id: "all", label: `All (${data.counts.all})` }, { id: "active", label: `Active (${data.counts.active})` }, { id: "paused", label: `Paused (${data.counts.paused})` },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <Tabs items={tabItems} value={query.tab} onChange={(id) => setParams({ tab: id === "all" ? null : id })} label="Campaign status" className="min-w-0 flex-1" />
        <div role="group" aria-label="Platform" className="inline-flex rounded-lg border border-border p-0.5 text-sm">
          {PLATFORMS.map((p) => (
            <button key={p.id} type="button" aria-pressed={query.platform === p.id} onClick={() => setParams({ platform: p.id || null })}
              className={cn("rounded-md px-3 py-1 text-xs font-medium transition-colors", query.platform === p.id ? "bg-accent text-accentFg" : "text-muted hover:text-fg")}>{p.label}</button>
          ))}
        </div>
      </div>

      {canEdit && chosen.length > 0 && (
        <div className="sticky top-2 z-20 flex animate-fade-in flex-wrap items-center gap-2 rounded-xl border border-accent/40 bg-card px-3 py-2 text-sm shadow-lg">
          <span className="font-medium">{chosen.length} selected</span>
          <Button variant="secondary" disabled={busy} onClick={() => bulk("PAUSED")}>Pause</Button>
          <Button variant="secondary" disabled={busy} onClick={() => { const p = chosen.filter((r) => r.status === "PAUSED"); if (p.length) setResume({ names: p.map((r) => r.name), daily: p.reduce((a, r) => a + (r.budgetType === "DAILY" ? r.budget ?? 0 : 0), 0), go: () => bulk("ACTIVE") }); else bulk("ACTIVE"); }}>Turn on</Button>
          <Button variant="secondary" disabled={busy} onClick={() => bulk("DUP")}>Duplicate</Button>
          <Button variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      {/* The global create button floats at the bottom right: pad the table's own scroll box so it never covers the last cells. */}
      <div className="[&_.overflow-auto]:pb-24 [&_.overflow-auto]:pr-20">
        <DataTable<Item>
          id="campaign-list" caption="Campaigns with results for the chosen dates" exportName="campaigns"
          columns={columns} rows={items} rowKey={itemKey} totals={totals} loading={navPending}
          selectable selectedKeys={selected} onSelectionChange={(k) => setSelected(new Set([...k].filter((x) => x.startsWith("c:"))))}
          searchPlaceholder="Search campaigns"
          filterChips={<CampaignFilters q={query} options={data.options} setParams={setParams} />}
          emptyTitle="No campaigns match these filters" emptyDescription="Try another tab, platform or date range, or clear your filters."
          serverMode={{
            page: data.page, pageSize: query.pageSize, total: data.total, sort, search: query.q,
            onChange: (n) => {
              if (n.search !== undefined && n.search !== query.q) {
                if (searchTimer.current) clearTimeout(searchTimer.current);
                const v = n.search;
                searchTimer.current = setTimeout(() => setParams({ q: v || null }), 350);
                return;
              }
              const patch: Record<string, string | null> = { page: n.page ? String(n.page) : null };
              if (n.sort) { patch.sort = n.sort.id; patch.dir = n.sort.desc ? null : "asc"; } else { patch.sort = null; patch.dir = null; }
              setParams(patch, true);
            },
          }}
        />
      </div>
      <p className="text-xs text-muted">Totals cover every campaign that matches your filters, not just this page. Click a budget or target to edit it. Press Enter to save, Esc to cancel.</p>

      <Dialog open={!!resume} onClose={() => setResume(null)} title={`Turn on ${resume?.names.length ?? 0} ${(resume?.names.length ?? 0) > 1 ? "items" : "item"}?`}
        description="Switched-on campaigns start spending. Demo accounts never spend real money.">
        {resume && (<>
          <ul className="max-h-40 list-disc space-y-0.5 overflow-auto pl-5 text-sm">{resume.names.map((n) => <li key={n}>{n}</li>)}</ul>
          <p className="mt-3 text-sm text-muted">Combined daily budget: <strong className="text-fg">{formatInr(resume.daily)}</strong> per day (lifetime budgets not included).</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResume(null)}>Cancel</Button>
            <Button onClick={() => { const go = resume.go; setResume(null); go(); }}>Yes, turn on</Button>
          </div></>)}
      </Dialog>
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} title="Raise budget by a lot?"
        description={confirm && <>{confirm.target.name}: {confirm.before == null ? "-" : formatInr(confirm.before)} to <strong>{formatInr(confirm.after)}</strong>. {confirm.reason}</>}
        confirmLabel="Yes, raise it" onConfirm={() => { const c = confirm!; setConfirm(null); startTransition(() => void run(c.target, c.change, c.optimistic, c.rollback, { confirmed: true, before: c.before, label: `Budget for "${c.target.name}" is now ${formatInr(c.after)}.` })); }} />
    </div>
  );
}
