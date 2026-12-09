"use client";
import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { timeAgo } from "@/lib/format";
import { describeCond, emptyGroup, type FeedFilterConfig } from "@/lib/feeds/rules";
import { ATTRIBUTE_KEYS, type Channel } from "@/lib/feeds/schema";
import type { FeedConfig, FeedLogRow, FeedSummary, PipelineResult } from "@/lib/feeds/types";
import { previewFeed, pullFeed, saveFilters } from "@/server/feeds/actions";
import { ColumnMapper } from "./column-mapper";
import { ChannelPanel } from "./channel-panel";
import { ConditionBuilder } from "./condition-builder";
import { LogsPanel } from "./logs-panel";
import { SampleTable } from "./sample-table";

const STEPS = [
  { id: "1", label: "1. Connect" },
  { id: "2", label: "2. Filter (optional)" },
  { id: "3", label: "3. Map and download" },
];

export function FeedFlow({ feed, cfg, logs, canEdit, canExport }: { feed: FeedSummary; cfg: FeedConfig; logs: FeedLogRow[]; canEdit: boolean; canExport: boolean }) {
  const [step, setStep] = useState("1");
  const [pull, setPull] = useState<PipelineResult | null>(null);
  const [pulling, startPull] = useTransition();
  const [pullErr, setPullErr] = useState<string | null>(null);
  const [filters, setFilters] = useState<FeedFilterConfig[]>(cfg.filters);
  const [filterRes, setFilterRes] = useState<PipelineResult | null>(null);
  const [savingF, startSaveF] = useTransition();
  const [channel, setChannel] = useState<Channel>("GOOGLE");
  const [mapVersion, setMapVersion] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);

  const load = useCallback(async () => {
    const r = await previewFeed(feed.id);
    if (r.ok) { setFilterRes(r.result); setPull((p) => p ?? r.result); }
    setInitialLoading(false);
  }, [feed.id]);
  useEffect(() => { void load(); }, [load]);

  const columns = pull?.columns ?? filterRes?.columns ?? [];
  const fieldChoices = [...new Set([...columns, ...ATTRIBUTE_KEYS])];

  const doPull = () => startPull(async () => {
    const r = await pullFeed(feed.id);
    if (r.ok) { setPull(r.result); setPullErr(null); toast.success(`Found ${r.result.total.toLocaleString("en-IN")} products.`); void load(); }
    else { setPullErr(r.error); toast.error(r.error); }
  });
  const doSaveFilters = () => startSaveF(async () => {
    const r = await saveFilters(feed.id, filters);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success("Filters saved.");
    await load();
    setMapVersion((v) => v + 1);
  });
  const updateFilter = (i: number, f: FeedFilterConfig) => setFilters((fs) => fs.map((x, j) => (j === i ? f : x)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <Link href="/catalog-manager/feeds" className="inline-flex items-center gap-1 hover:text-fg"><ArrowLeft size={14} /> All feeds</Link>
        <span aria-hidden>/</span>
        <span className="text-fg">{feed.name}</span>
        <Badge tone={feed.status === "ACTIVE" ? "success" : feed.status === "ERROR" ? "danger" : "neutral"}>{feed.status === "ACTIVE" ? "Ready" : feed.status === "ERROR" ? "Problem" : "Not pulled yet"}</Badge>
      </div>
      <Tabs items={STEPS} value={step} onChange={setStep} label="Feed steps" idPrefix="feedstep" controls />

      {step === "1" && (
        <Card className="space-y-4" id="feedstep-panel-1" role="tabpanel" aria-labelledby="feedstep-1">
          <div>
            <h2 className="text-base font-semibold">Connect your product feed</h2>
            <p className="text-sm text-muted" suppressHydrationWarning>Source: <span className="text-fg">{feed.sourceLabel}</span>{feed.lastFetchAt ? ` - last pulled ${timeAgo(feed.lastFetchAt)}${feed.lastRowCount != null ? ` (${feed.lastRowCount.toLocaleString("en-IN")} rows)` : ""}` : ""}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={doPull} disabled={!canEdit || pulling}><RefreshCw size={14} className={pulling ? "animate-spin" : ""} /> {pulling ? "Pulling..." : feed.lastFetchAt ? "Pull again" : "Pull products"}</Button>
          </div>
          {pullErr && <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{pullErr}</div>}
          {initialLoading && !pull && <p className="text-sm text-muted" role="status">Loading a preview...</p>}
          {pull && (
            <div className="space-y-2">
              <p className="flex items-center gap-2 text-sm"><CheckCircle2 size={16} className="text-success" /> {pull.total.toLocaleString("en-IN")} rows, {pull.columns.length} columns</p>
              {pull.warnings.length > 0 && <ul className="list-disc pl-5 text-sm text-warning">{pull.warnings.slice(0, 5).map((w) => <li key={w}>{w}</li>)}</ul>}
              <SampleTable columns={pull.columns.slice(0, 12)} rows={pull.rawSample.slice(0, 5)} caption="First rows of your feed" />
            </div>
          )}
          <LogsPanel feedId={feed.id} initial={logs} />
          <div className="flex justify-end"><Button onClick={() => setStep("2")}>Next: filters <ArrowRight size={14} /></Button></div>
        </Card>
      )}

      {step === "2" && (
        <Card className="space-y-4" id="feedstep-panel-2" role="tabpanel" aria-labelledby="feedstep-2">
          <div>
            <h2 className="text-base font-semibold">Choose which products to include</h2>
            <p className="text-sm text-muted">Optional. Keep only products that match, or remove ones you do not want to advertise (for example drafts or samples). Filters run in order.</p>
          </div>
          {filters.length === 0 && <p className="text-sm text-muted">No filters. Every product in the feed is included.</p>}
          {filters.map((f, i) => (
            <div key={i} className="space-y-3 rounded-xl border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <Select aria-label={`Filter ${i + 1} type`} className="w-60" value={f.mode} disabled={!canEdit} onChange={(e) => updateFilter(i, { ...f, mode: e.target.value as "include" | "exclude" })}>
                  <option value="exclude">Remove products where...</option>
                  <option value="include">Keep only products where...</option>
                </Select>
                <Button variant="ghost" aria-label={`Remove filter ${i + 1}`} disabled={!canEdit} onClick={() => setFilters((fs) => fs.filter((_, j) => j !== i))}><Trash2 size={14} /></Button>
              </div>
              <ConditionBuilder label={`Filter ${i + 1} conditions`} value={f.tree} fields={fieldChoices} disabled={!canEdit} onChange={(tree) => updateFilter(i, { ...f, tree })} />
              {f.tree.rules.length > 0 && <p className="text-xs text-muted">{f.mode === "include" ? "Keep only" : "Remove"} products where {describeCond(f.tree)}</p>}
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={!canEdit || filters.length >= 10} onClick={() => setFilters((fs) => [...fs, { mode: "exclude", tree: emptyGroup() }])}><Plus size={14} /> Add a filter</Button>
            <Button disabled={!canEdit || savingF} onClick={doSaveFilters}>{savingF ? "Saving..." : "Save and preview"}</Button>
          </div>
          {filterRes && (
            <div className="rounded-lg bg-surface2 p-3 text-sm" role="status">
              <p><span className="font-medium">{filterRes.kept.toLocaleString("en-IN")}</span> of {filterRes.total.toLocaleString("en-IN")} products will be included (saved filters).</p>
              {filterRes.filterSteps.map((s, i) => <p key={i} className="text-muted">{s.description}: {s.before.toLocaleString("en-IN")} to {s.after.toLocaleString("en-IN")}</p>)}
            </div>
          )}
          <LogsPanel feedId={feed.id} step="FILTER" initial={logs} />
          <div className="flex justify-between"><Button variant="secondary" onClick={() => setStep("1")}><ArrowLeft size={14} /> Back</Button><Button onClick={() => setStep("3")}>Next: map fields <ArrowRight size={14} /></Button></div>
        </Card>
      )}

      {step === "3" && (
        <Card className="space-y-5" id="feedstep-panel-3" role="tabpanel" aria-labelledby="feedstep-3">
          <div>
            <h2 className="text-base font-semibold">Map your columns and download the feed</h2>
            <p className="text-sm text-muted">First match your columns to AdPilot attributes. Then check the fields Google or Meta need and download the file. For if/then rules, use <Link href={`/catalog-manager/mapping?feed=${feed.id}`} className="text-accent underline">Mapping</Link>.</p>
          </div>
          <ColumnMapper key={columns.join("|")} feedId={feed.id} columns={columns} sample={pull?.rawSample ?? []} initial={cfg.sourceMap} canEdit={canEdit} onSaved={() => setMapVersion((v) => v + 1)} />
          <div className="space-y-3">
            <Tabs items={[{ id: "GOOGLE", label: "Map to Google" }, { id: "META", label: "Map to Meta" }]} value={channel} onChange={(c) => setChannel(c as Channel)} label="Channel" idPrefix="feedchan" />
            <ChannelPanel key={channel} feedId={feed.id} channel={channel} initial={channel === "GOOGLE" ? cfg.googleMap : cfg.metaMap} extraAttributes={cfg.rules.map((r) => r.setAttribute)} canEdit={canEdit} canExport={canExport} version={mapVersion} />
          </div>
          <LogsPanel feedId={feed.id} initial={logs} />
          <div className="flex justify-start"><Button variant="secondary" onClick={() => setStep("2")}><ArrowLeft size={14} /> Back</Button></div>
        </Card>
      )}
    </div>
  );
}
