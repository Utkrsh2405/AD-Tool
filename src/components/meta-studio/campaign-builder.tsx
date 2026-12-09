"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { ChipSelect, PreviewConfirm, SectionCard, SimulatedBadge, StudioStepper, SummaryPanel } from "@/components/studio";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { checkMetaFormAction, publishMetaDraftAction, saveMetaDraftAction, type FormCheck } from "@/server/meta-studio/campaign";
import type { BuilderData } from "@/server/meta-studio/loaders";
import type { SavedAudienceForm } from "@/server/meta-studio/types";
import { advisoryWarnings, emptyBuilderForm, type BuilderForm } from "./build-spec";
import { BudgetSection, CreativeSection, GoalSection, PlacementsSection, ScheduleSection } from "./builder-parts";
import { clearBasket, readBasket } from "./basket";
import { ReachPanel, TargetingFields } from "./targeting-fields";

const STEPS = [
  { id: "goal", label: "Goal" }, { id: "budget", label: "Budget and bidding" }, { id: "schedule", label: "Schedule" },
  { id: "places", label: "Where ads show" }, { id: "audience", label: "Audience" }, { id: "creative", label: "Ads and tracking" },
];
const KIND_SHORT: Record<string, string> = { CUSTOMER_LIST: "Customers", WEBSITE: "Website", ENGAGEMENT: "Engaged", CATALOG: "Catalog", LOOKALIKE: "Lookalike", SAVED: "Saved" };

export function CampaignBuilder({ data, canEdit, importBasket }: { data: BuilderData; canEdit: boolean; importBasket: boolean }) {
  const [f, setF] = useState<BuilderForm>(() => data.initial?.form ?? emptyBuilderForm(data.pixelId, data.pageId));
  const [draftId, setDraftId] = useState<string | undefined>(data.initial?.draftId);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ paused: boolean; simulated: boolean } | null>(null);
  const [basketN, setBasketN] = useState(0);
  const idRef = useRef(draftId);
  idRef.current = draftId;
  const set = (p: Partial<BuilderForm>) => { setF((x) => ({ ...x, ...p })); setDirty(true); };

  useEffect(() => { if (importBasket) setBasketN(readBasket().length); }, [importBasket]);

  const [check, setCheck] = useState<FormCheck | null>(null);
  useEffect(() => {
    const t = window.setTimeout(async () => {
      const r = await checkMetaFormAction(data.accountId, f).catch(() => null);
      if (r?.ok) setCheck(r.data);
    }, 400);
    return () => window.clearTimeout(t);
  }, [f, data.accountId]);
  const problems = check?.problems ?? [];
  const advice = useMemo(() => advisoryWarnings(f), [f]);
  const worst = { total: check ? check.worstCaseInr : 0, perDay: check ? check.worstCaseInr : 0, note: check?.worstCaseNote ?? "" };
  const blocking = problems.length > 0;

  // Autosave a partial draft a few seconds after the last change.
  useEffect(() => {
    if (!dirty || !canEdit || !f.name.trim() || done) return;
    const t = window.setTimeout(async () => {
      setSaving(true);
      const r = await saveMetaDraftAction(data.accountId, { draftId: idRef.current, form: f, partial: true }).catch(() => null);
      setSaving(false);
      if (r?.ok) { setDraftId(r.data.draftId); setSavedAt(new Date()); setDirty(false); }
    }, 3000);
    return () => window.clearTimeout(t);
  }, [f, dirty, canEdit, data.accountId, done]);

  function importPicks() {
    const items = readBasket();
    setF((x) => ({
      ...x,
      interests: [...x.interests, ...items.filter((i) => i.type === "interest" && !x.interests.some((y) => y.id === i.id)).map((i) => ({ id: i.id, name: i.name }))],
      behaviors: [...x.behaviors, ...items.filter((i) => i.type === "behavior" && !x.behaviors.some((y) => y.id === i.id)).map((i) => ({ id: i.id, name: i.name }))],
      languages: [...x.languages, ...items.filter((i) => i.type === "language" && !x.languages.some((y) => y.id === Number(i.id))).map((i) => ({ id: Number(i.id), name: i.name }))],
      regions: [...x.regions, ...items.filter((i) => i.type === "geo" && i.geoType !== "city" && !x.regions.some((y) => y.key === i.id)).map((i) => ({ key: i.id, name: i.name }))],
      cities: [...x.cities, ...items.filter((i) => i.type === "geo" && i.geoType === "city" && !x.cities.some((y) => y.key === i.id)).map((i) => ({ key: i.id, name: i.name }))],
    }));
    setDirty(true); clearBasket(); setBasketN(0);
    toast.success(`Added ${items.length} saved targeting item${items.length === 1 ? "" : "s"}.`);
  }

  async function saveNow() {
    setSaving(true); setError(null);
    const r = await saveMetaDraftAction(data.accountId, { draftId, form: f, partial: true });
    setSaving(false);
    if (!r.ok) { setError(r.error); toast.error(r.error); return; }
    setDraftId(r.data.draftId); setSavedAt(new Date()); setDirty(false);
    toast.success("Draft saved.");
  }
  async function publish(live: boolean, typed?: string) {
    setBusy(true); setError(null);
    const r = await publishMetaDraftAction(data.accountId, { draftId, form: f, confirmLive: live ? typed ?? "" : undefined, confirmedWorstCase: worst.total });
    setBusy(false);
    if (!r.ok) { setError(r.error); toast.error(r.error); setOpen(false); return; }
    setDraftId(r.data.draftId); setOpen(false); setDone({ paused: r.data.paused, simulated: r.data.simulated });
    toast.success(r.data.paused ? "Campaign created and paused. Nothing is spending." : "Campaign is live.");
  }

  const formForAudience: SavedAudienceForm = { ageMin: f.ageMin, ageMax: f.ageMax, genders: f.genders, regions: f.regions, cities: f.cities, interests: f.interests, behaviors: f.behaviors, languages: f.languages };
  const complete = {
    goal: f.name.trim().length > 0 && (f.salesType !== "CATALOG" || f.objective !== "SALES" || !!f.productSetId),
    budget: (f.budgetInr ?? 0) > 0 && (f.bidStrategy === "LOWEST_COST" || (f.bidStrategy === "ROAS_FLOOR" ? !!f.roasFloor : !!f.bidCapInr)),
    schedule: f.budgetType === "DAILY" || !!f.endDate,
    places: f.placementsAuto || Object.values(f.placements).some((v) => v?.length),
    audience: f.ageMin <= f.ageMax,
    creative: f.creatives.length > 0 && f.creatives.every((c) => c.primaryText.trim() && c.headline.trim() && /^https?:\/\//.test(c.landingUrl)),
  };
  const steps = STEPS.map((s) => ({ ...s, complete: complete[s.id as keyof typeof complete] }));
  const readyToReview = canEdit && !blocking && Object.values(complete).every(Boolean);
  const audOpts = data.audiences.map((a) => ({ value: a.externalId, label: `${a.name} (${KIND_SHORT[a.kind] ?? a.kind})` }));

  if (done) {
    return (
      <Card className="mx-auto max-w-lg space-y-3 p-6 text-center">
        <CheckCircle2 className="mx-auto text-success" size={32} aria-hidden />
        <h2 className="text-lg font-semibold">{done.paused ? "Campaign created, paused" : "Campaign is live"}</h2>
        <p className="text-sm text-muted">{done.paused ? "Nothing is spending yet. Switch it on from Campaigns when you are happy." : "It can take a few minutes to start delivering."}</p>
        {done.simulated && <p className="flex items-center justify-center gap-2 text-sm text-muted"><SimulatedBadge /> Demo account: no real ad was created.</p>}
        <div className="flex justify-center gap-2"><Link href="/campaigns" className={buttonClass("primary")}>See campaigns</Link><Button variant="secondary" onClick={() => { setDone(null); setF(emptyBuilderForm(data.pixelId, data.pageId)); setDraftId(undefined); }}>Build another</Button></div>
      </Card>
    );
  }
  if (data.draftLocked) return <p className="text-sm">This campaign was already published. <Link className="text-accent underline" href="/campaigns">See your campaigns</Link></p>;
  if (!canEdit) return <p className="text-sm text-muted">Building campaigns needs the Marketer role or higher. Ask an admin to upgrade your role.</p>;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[10rem_minmax(0,1fr)] xl:grid-cols-[10rem_minmax(0,1fr)_19rem]">
      <StudioStepper steps={steps} />
      <div className="min-w-0 space-y-4">
        {basketN > 0 && (
          <Card className="flex flex-wrap items-center gap-3 border-accent/30 bg-accent/5 p-3 text-sm">
            <span className="flex-1">You saved {basketN} targeting item{basketN === 1 ? "" : "s"} in the Targeting library.</span>
            <Button variant="secondary" onClick={importPicks}>Add them to this campaign</Button>
          </Card>
        )}
        <SectionCard id="goal" number={1} title="What do you want from this campaign?" description="Pick the goal and name it." complete={complete.goal}><GoalSection f={f} set={set} data={data} /></SectionCard>
        <SectionCard id="budget" number={2} title="Budget and bidding" description="How much to spend and how Meta should bid." complete={complete.budget}><BudgetSection f={f} set={set} data={data} /></SectionCard>
        <SectionCard id="schedule" number={3} title="Schedule" description="When it runs and how sales are counted." complete={complete.schedule}><ScheduleSection f={f} set={set} /></SectionCard>
        <SectionCard id="places" number={4} title="Where ads show" description="Facebook, Instagram and more." complete={complete.places}><PlacementsSection f={f} set={set} /></SectionCard>
        <SectionCard id="audience" number={5} title="Who sees your ads" description="Choose people by audience, place, age and interest." complete={complete.audience}>
          <div className="space-y-5">
            <Switch checked={f.advantagePlus} onChange={(v) => set({ advantagePlus: v })} label="Advantage+ audience: let Meta find more people who may buy" />
            <p className="-mt-3 text-xs text-muted">{f.advantagePlus ? "Meta treats your choices below as suggestions and may reach beyond them when it helps." : "Meta sticks closely to the choices below."}</p>
            <div className="space-y-2">
              <p className="text-sm font-medium">Include these audiences</p>
              {audOpts.length === 0 ? <p className="text-xs text-muted">No ready audiences yet. <Link className="text-accent underline" href="/meta-ads/audiences">Create one</Link>.</p> :
                <ChipSelect multiple label="Audiences to include" options={audOpts} value={f.includeIds} onChange={(v) => set({ includeIds: v, excludeIds: f.excludeIds.filter((x) => !v.includes(x)) })} />}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Leave out these audiences</p>
              <p className="text-xs text-muted">Good idea: leave out recent buyers so you do not pay to show ads to people who just bought.</p>
              {audOpts.length > 0 && <ChipSelect multiple label="Audiences to exclude" options={audOpts} value={f.excludeIds} onChange={(v) => set({ excludeIds: v, includeIds: f.includeIds.filter((x) => !v.includes(x)) })} />}
            </div>
            <TargetingFields accountId={data.accountId} value={formForAudience} onChange={(v) => set({ ageMin: v.ageMin, ageMax: v.ageMax, genders: v.genders, regions: v.regions, cities: v.cities, interests: v.interests, behaviors: v.behaviors, languages: v.languages })} idPrefix="cb" />
            <div className="xl:hidden"><ReachPanel accountId={data.accountId} form={formForAudience} includeIds={f.includeIds} excludeIds={f.excludeIds} /></div>
          </div>
        </SectionCard>
        <SectionCard id="creative" number={6} title="Ads and tracking" description="Pick your images or videos, write the text, set tracking." complete={complete.creative}><CreativeSection f={f} set={set} data={data} /></SectionCard>
      </div>
      <div className="space-y-4 lg:col-start-2 xl:col-start-3">
        <div className="hidden xl:block"><ReachPanel accountId={data.accountId} form={formForAudience} includeIds={f.includeIds} excludeIds={f.excludeIds} /></div>
        <SummaryPanel
          title="Your campaign"
          rows={[
            { label: "Goal", value: f.objective === "SALES" ? "Sales" : f.objective === "LEADS" ? "Leads" : f.objective === "TRAFFIC" ? "Traffic" : "Awareness" },
            { label: "Budget", value: f.budgetInr ? `${formatInr(f.budgetInr)} ${f.budgetType === "DAILY" ? "a day" : "total"}` : "Not set" },
            { label: "Most it could spend", value: check ? formatInr(worst.total) : "Checking..." },
            { label: "Ads", value: formatNumberIndian(f.creatives.length) },
            { label: "Starts", value: "Paused" },
          ]}
          notes={worst.note ? [worst.note] : []}
          footer={
            <>
              {(problems.length > 0 || advice.length > 0) && (
                <ul className="space-y-1 rounded-lg border border-warning/40 bg-warning/10 p-2 text-xs text-warning" aria-label="Things to fix">
                  {[...new Set([...problems, ...advice])].slice(0, 6).map((p) => <li key={p} className="flex gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />{p}</li>)}
                </ul>
              )}
              {error && <p role="alert" className="text-xs text-danger">{error}</p>}
              <Button variant="secondary" className="w-full" disabled={saving || !f.name.trim()} onClick={saveNow}>{saving ? "Saving..." : "Save draft"}</Button>
              <Button className="w-full" disabled={!readyToReview} onClick={() => setOpen(true)}>Review and create</Button>
              <p className="text-center text-xs text-muted" aria-live="polite">{saving ? "Saving..." : savedAt ? `Saved ${savedAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST` : dirty ? "Unsaved changes" : "Saved automatically"}</p>
            </>
          }
        />
      </div>
      <PreviewConfirm open={open} onClose={() => !busy && setOpen(false)} busy={busy} simulated={data.simulated} allowLive worstCaseInr={worst.total} worstCaseNote={worst.note} onConfirm={({ live, typed }) => publish(live, typed)}
        title="Create this campaign?"
        summary={[
          `"${f.name}" with ${f.creatives.length} ad${f.creatives.length === 1 ? "" : "s"} on Facebook and Instagram.`,
          `${formatInr(f.budgetInr ?? 0)} ${f.budgetType === "DAILY" ? "a day" : "in total"}, ${f.budgetLevel === "CBO" ? "set for the whole campaign" : "set per ad set"}.`,
          `For people aged ${f.ageMin} to ${f.ageMax} in ${f.regions.length + f.cities.length ? [...f.regions, ...f.cities].map((p) => p.name).join(", ") : "all of India"}.`,
          f.includeIds.length || f.excludeIds.length ? `${f.includeIds.length} audiences included, ${f.excludeIds.length} left out.` : "No saved audiences added.",
          "Everything is created paused. Nothing spends until you switch it on, unless you choose to start right away below.",
        ]}
        warnings={advice.filter((a) => /still creates|Advantage\+/.test(a))} />
    </div>
  );
}
