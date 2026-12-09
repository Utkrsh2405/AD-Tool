"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { BookmarkPlus, Copy, FolderOpen } from "lucide-react";
import type { GoogleUserListItem, SearchBidding, SearchCampaignAdvancedSpec, SearchPreviewResult } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { Field, MoneyInput, PreviewConfirm, SectionCard, SimulatedBadge, StudioStepper, SummaryPanel } from "@/components/studio";
import { createSearchCampaignAction, listSearchDraftsAction, previewSearchAction, saveSearchDraftAction } from "@/server/google-studio/actions-search";
import { listAudiencesAction } from "@/server/google-studio/actions-audience";
import { listKeywordListsAction } from "@/server/google-studio/actions-lists";
import type { KeywordListView, StudioState } from "@/server/google-studio/types";
import { formatInr } from "@/lib/format";
import { AudiencesSection, ExtensionsSection, NegativesSection, TrackingSection } from "./extras";
import { KeywordGroupsBuilder } from "./keyword-groups";
import { DevicesNetworks, LocationsSection, ScheduleSection } from "./targeting";
import { completeness, defaultForm, fromSpec, toSpec, type Form } from "./search-form";

const BIDS: { id: SearchBidding["strategy"]; label: string; help: string }[] = [
  { id: "MAXIMIZE_CONVERSIONS", label: "Get the most sales", help: "Google spends your budget to get as many purchases as it can. Best when you track purchases." },
  { id: "MAXIMIZE_CONVERSION_VALUE", label: "Get the most sales value", help: "Google aims for bigger orders, not just more orders. Good when product prices vary a lot." },
  { id: "TARGET_CPA", label: "Aim for a cost per sale", help: "You say what one sale should cost, Google tries to stay near it." },
  { id: "TARGET_ROAS", label: "Aim for a return on ad spend", help: "ROAS means rupees of sales for each rupee of ads. 4 means Rs 4 back per Rs 1 spent." },
  { id: "MAXIMIZE_CLICKS", label: "Get the most visitors", help: "Google gets as many clicks as possible. Use it when you are new and have no sales data yet." },
  { id: "MANUAL_CPC", label: "I set the price per click", help: "You control the most you pay for a click on each group. More work, more control." },
];

/** Long repeated warnings (one per overlapping keyword) would bury the Create button. */
function capWarnings(w: string[], max = 6): string[] {
  return w.length <= max ? w : [...w.slice(0, max), `And ${w.length - max} more similar notes. Fix the ones above first.`];
}

export function SearchBuilder({ state }: { state: StudioState }) {
  const [f, setF] = useState<Form>(defaultForm);
  const set = (p: Partial<Form>) => setF((cur) => ({ ...cur, ...p }));
  const [lists, setLists] = useState<KeywordListView[]>([]);
  const [remote, setRemote] = useState<GoogleUserListItem[]>([]);
  const [saved, setSaved] = useState<{ id: string; name: string; template: boolean; spec: unknown }[]>([]);
  const [loadOpen, setLoadOpen] = useState(false);
  const [preview, setPreview] = useState<{ p: SearchPreviewResult; worst: number; sim: boolean; problems: string[] } | null>(null);
  const [previewing, startPreview] = useTransition();
  const [creating, setCreating] = useState(false);
  const [done, setDone] = useState<{ paused: boolean; msg: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    void listKeywordListsAction().then(setLists).catch(() => undefined);
    void listAudiencesAction().then((r) => setRemote(r.remote)).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
  const update = (p: Partial<Form>) => { setDirty(true); set(p); };

  const done_ = completeness(f);
  const steps = [
    { id: "basics", label: "Goal & basics" }, { id: "budget", label: "Budget & bidding" }, { id: "where", label: "Locations & languages" }, { id: "schedule", label: "Schedule" },
    { id: "devices", label: "Devices & networks" }, { id: "keywords", label: "Keyword groups & ads" }, { id: "negatives", label: "Negative keywords" }, { id: "extensions", label: "Extensions" },
    { id: "audiences", label: "Audiences" }, { id: "tracking", label: "Tracking" },
  ].map((s) => ({ ...s, complete: s.id === "devices" ? true : s.id === "negatives" ? true : done_[s.id] }));
  const required = ["basics", "budget", "where", "schedule", "keywords", "ads"];
  const ready = required.every((k) => done_[k]);
  const missing = required.filter((k) => !done_[k]).map((k) => ({ basics: "name and website", budget: "budget", where: "locations", schedule: "dates", keywords: "keywords in every group", ads: "3 headlines and 2 descriptions in every group" }[k]));

  const kwCount = f.groups.reduce((n, g) => n + g.keywords.length, 0);
  const cap = state.maxDailyBudgetInr;
  const spec = useMemo(() => toSpec(f), [f]);
  const bid = f.bidding;

  const setStrategy = (s: SearchBidding["strategy"]) => {
    const next: SearchBidding = s === "TARGET_CPA" ? { strategy: s, targetCpaInr: 500 } : s === "TARGET_ROAS" ? { strategy: s, targetRoas: 4 } : s === "MANUAL_CPC" ? { strategy: s } : { strategy: s } as SearchBidding;
    update({ bidding: next });
  };

  function runPreview() {
    setProblem(null);
    startPreview(async () => {
      const r = await previewSearchAction(spec);
      if (!r.ok) { setProblem(r.error); toast.error(r.error); return; }
      setPreview({ p: r.preview, worst: r.worstCaseInr, sim: r.simulated, problems: r.problems });
    });
  }
  async function create(live: boolean) {
    if (!preview) return;
    setCreating(true);
    const r = await createSearchCampaignAction({ spec, live, confirmedWorstCaseInr: preview.worst, confirmLive: live ? "LAUNCH" : undefined });
    setCreating(false);
    if (!r.ok) { toast.error(r.error); setProblem(r.error); setPreview(null); return; }
    setPreview(null); setDirty(false); setDone({ paused: r.paused, msg: r.message });
    toast.success(r.message);
  }
  async function saveDraft(template: boolean) {
    const r = await saveSearchDraftAction({ spec: toSpec(f), template });
    if (r.ok) { toast.success(template ? "Saved as a template." : "Draft saved."); setDirty(false); } else toast.error(r.error);
  }

  if (done) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-border bg-card p-6 text-center shadow-sm">
        <h2 className="text-lg font-semibold">{done.paused ? "Campaign created, paused" : "Campaign is live"}</h2>
        <p className="mt-2 text-sm text-muted">{done.msg}</p>
        <div className="mt-4 flex justify-center gap-2"><Link href="/campaigns" className="rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-accentFg">View campaigns</Link><Button variant="secondary" onClick={() => { setF(defaultForm()); setDone(null); }}>Build another</Button></div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={async () => { setSaved(await listSearchDraftsAction()); setLoadOpen(true); }}><FolderOpen size={14} aria-hidden /> Open draft or template</Button>
        <Button variant="secondary" onClick={() => saveDraft(false)} disabled={!state.canWrite}>Save draft</Button>
        <Button variant="secondary" onClick={() => saveDraft(true)} disabled={!state.canWrite}><BookmarkPlus size={14} aria-hidden /> Save as template</Button>
        <Button variant="ghost" onClick={() => { setF({ ...f, name: `${f.name || "Campaign"} (copy)` }); toast.info("Duplicated. Change the name and settings, then create."); }}><Copy size={14} aria-hidden /> Duplicate</Button>
        {state.demo && <SimulatedBadge />}
      </div>

      <div className="grid gap-6 lg:grid-cols-[200px_1fr] xl:grid-cols-[200px_1fr_300px]">
        <StudioStepper steps={steps} />
        <div className="min-w-0 space-y-4">
          <SectionCard id="basics" number={1} title="Goal & basics" description="Name your campaign and say where people should land." complete={done_.basics}>
            <Field label="Campaign name" htmlFor="c-name" hint="Only you see this."><Input id="c-name" value={f.name} maxLength={100} onChange={(e) => update({ name: e.target.value })} placeholder="Shoes - Search - Dec" /></Field>
            <Field label="Your website page" htmlFor="c-url" hint="Where people go when they click. Use your store, collection or product page."><Input id="c-url" type="url" value={f.finalUrl} onChange={(e) => update({ finalUrl: e.target.value })} placeholder="https://yourstore.in/collections/shoes" /></Field>
            <p className="text-xs text-muted">Goal: get sales from people searching Google. Search campaigns show text ads when someone types words you picked.</p>
          </SectionCard>

          <SectionCard id="budget" number={2} title="Budget & bidding" description="How much to spend each day and how Google should spend it." complete={done_.budget}>
            <Field label="Daily budget" htmlFor="c-budget" hint={`Google may spend up to double on a busy day, but never more than twice your monthly average. Safety limit Rs ${cap.toLocaleString("en-IN")} a day.`}>
              <MoneyInput id="c-budget" label="Daily budget" value={f.budget} onChange={(v) => update({ budget: v })} min={100} cap={cap} />
            </Field>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">How should Google bid?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {BIDS.map((b) => (
                  <label key={b.id} className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${bid.strategy === b.id ? "border-accent bg-accent/5" : "border-border"}`}>
                    <input type="radio" name="bid" className="mt-1 accent-[hsl(var(--accent))]" checked={bid.strategy === b.id} onChange={() => setStrategy(b.id)} />
                    <span><span className="block font-medium">{b.label}</span><span className="text-xs text-muted">{b.help}</span></span>
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">Enhanced CPC is not offered: Google is retiring it.</p>
            </fieldset>
            {(bid.strategy === "TARGET_CPA" || bid.strategy === "MAXIMIZE_CONVERSIONS") && (
              <Field label={bid.strategy === "TARGET_CPA" ? "Target cost per sale" : "Cost per sale limit"} htmlFor="c-cpa" optional={bid.strategy !== "TARGET_CPA"} hint="About how much one sale should cost you.">
                <MoneyInput id="c-cpa" label="Target cost per sale" value={bid.targetCpaInr ?? null} onChange={(v) => update({ bidding: { ...bid, targetCpaInr: v ?? undefined } as SearchBidding })} />
              </Field>
            )}
            {(bid.strategy === "TARGET_ROAS" || bid.strategy === "MAXIMIZE_CONVERSION_VALUE") && (
              <Field label="Target return (ROAS)" htmlFor="c-roas" optional={bid.strategy !== "TARGET_ROAS"} hint="4 means Rs 4 of sales for every Rs 1 of ads.">
                <Input id="c-roas" type="number" min={0.1} max={100} step={0.1} value={bid.targetRoas ?? ""} onChange={(e) => update({ bidding: { ...bid, targetRoas: e.target.value ? Number(e.target.value) : undefined } as SearchBidding })} />
              </Field>
            )}
            {bid.strategy === "MAXIMIZE_CLICKS" && (
              <Field label="Highest price for one click" htmlFor="c-maxcpc" optional><MoneyInput id="c-maxcpc" label="Highest price per click" value={bid.maxCpcInr ?? null} onChange={(v) => update({ bidding: { strategy: "MAXIMIZE_CLICKS", maxCpcInr: v ?? undefined } })} /></Field>
            )}
          </SectionCard>

          <SectionCard id="where" number={3} title="Locations & languages" description="Who sees your ads, by place and language." complete={done_.where}><LocationsSection f={f} set={update} /></SectionCard>
          <SectionCard id="schedule" number={4} title="Schedule" description="When the campaign runs, and which hours." complete={done_.schedule} defaultOpen={false}><ScheduleSection f={f} set={update} /></SectionCard>
          <SectionCard id="devices" number={5} title="Devices & networks" description="Phones, computers and where ads can appear." complete defaultOpen={false}><DevicesNetworks f={f} set={update} /></SectionCard>
          <SectionCard id="keywords" number={6} title="Keyword groups & ads" description="Group keywords by theme and write an ad for each group." complete={done_.keywords && done_.ads}>
            <KeywordGroupsBuilder groups={f.groups} onChange={(groups) => update({ groups })} finalUrl={f.finalUrl} />
          </SectionCard>
          <SectionCard id="negatives" number={7} title="Negative keywords" description="Words that should never trigger your ad." complete defaultOpen={false}><NegativesSection f={f} set={update} lists={lists} /></SectionCard>
          <SectionCard id="extensions" number={8} title="Extensions" description="Extra links, facts and offers under your ad." complete={done_.extensions} defaultOpen={false}><ExtensionsSection f={f} set={update} /></SectionCard>
          <SectionCard id="audiences" number={9} title="Audiences" description="Past visitors and customers." complete defaultOpen={false}><AudiencesSection f={f} set={update} remote={remote} /></SectionCard>
          <SectionCard id="tracking" number={10} title="Tracking" description="Tags so your analytics knows the click came from Google." complete defaultOpen={false}><TrackingSection f={f} set={update} /></SectionCard>
        </div>

        <div className="lg:col-span-2 xl:col-span-1">
          <SummaryPanel
            rows={[
              { label: "Name", value: f.name || "Not set" },
              { label: "Daily budget", value: f.budget ? formatInr(f.budget) : "Not set" },
              { label: "Bidding", value: BIDS.find((b) => b.id === bid.strategy)?.label ?? "" },
              { label: "Groups", value: f.groups.length },
              { label: "Keywords", value: kwCount },
              { label: "Places", value: f.indiaWide && !f.includePlaces.length ? "All of India" : `${f.includePlaces.length} picked` },
            ]}
            notes={["Created paused. Nothing spends until you turn it on.", ...(ready ? [] : [`Still needed: ${missing.join(", ")}.`])]}
            footer={
              <>
                {problem && <p role="alert" className="text-xs text-danger">{problem}</p>}
                <Button className="w-full" disabled={!ready || previewing || !state.canWrite} onClick={runPreview}>{previewing ? "Checking with Google..." : "Preview before launch"}</Button>
                {!state.canWrite && <p className="text-xs text-warning">You need Marketer access to create campaigns.</p>}
              </>
            }
          />
        </div>
      </div>

      <PreviewConfirm
        open={!!preview} onClose={() => setPreview(null)} onConfirm={({ live }) => create(live)} busy={creating}
        title="Preview before launch" summary={preview?.p.summary ?? []} worstCaseInr={preview?.worst} worstCaseNote="Google can spend up to twice the daily budget on one busy day."
        allowLive simulated={preview?.sim} warnings={capWarnings([...(preview?.p.validation.errors.map((e) => e.message) ?? []), ...(preview?.problems ?? [])])}
      >
        {preview && (
          <div className="space-y-3">
            <table className="w-full text-sm"><caption className="sr-only">What will be created</caption><tbody>{preview.p.operations.map((o) => <tr key={o.type} className="border-t border-border first:border-0"><th scope="row" className="py-1 text-left font-normal text-muted">{o.type}</th><td className="py-1 text-right tabular-nums">{o.count}</td></tr>)}</tbody></table>
            {preview.p.adStrengthHints.map((h) => <div key={h.groupName} className="text-xs"><Badge tone={h.strength === "POOR" ? "danger" : h.strength === "AVERAGE" ? "warning" : "success"}>{h.strength.toLowerCase()}</Badge> <span className="ml-1">{h.groupName}</span>{h.tips[0] && <span className="text-muted">: {h.tips[0]}</span>}</div>)}
          </div>
        )}
      </PreviewConfirm>

      <Dialog open={loadOpen} onClose={() => setLoadOpen(false)} title="Drafts and templates" description="Pick one to load it into the form.">
        {saved.length === 0 ? <p className="text-sm text-muted">Nothing saved yet.</p> : (
          <ul className="max-h-80 divide-y divide-border overflow-auto">
            {saved.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 py-2 text-sm"><span className="truncate">{s.name} {s.template && <Badge>template</Badge>}</span>
                <Button variant="secondary" onClick={() => { setF(fromSpec(s.spec as SearchCampaignAdvancedSpec, s.template)); setLoadOpen(false); toast.success("Loaded."); }}>Load</Button></li>
            ))}
          </ul>
        )}
      </Dialog>
    </div>
  );
}
