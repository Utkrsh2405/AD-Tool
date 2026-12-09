"use client";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import type { GoogleUserListItem, ListingGroupFilter } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { Field, MoneyInput, PreviewConfirm, SectionCard, SimulatedBadge, TagInput } from "@/components/studio";
import { createShoppingAction, listImageAssetsAction, previewShoppingAction } from "@/server/google-studio/actions-shopping";
import { listAudiencesAction } from "@/server/google-studio/actions-audience";
import type { StudioState } from "@/server/google-studio/types";
import { cn } from "@/lib/utils";

const DIMS: { id: ListingGroupFilter["dimension"]; label: string }[] = [
  { id: "BRAND", label: "Brand" }, { id: "CATEGORY", label: "Google category" }, { id: "PRODUCT_TYPE", label: "Product type" }, { id: "ITEM_ID", label: "Product ID" },
  { id: "CUSTOM_LABEL_0", label: "Custom label 0" }, { id: "CUSTOM_LABEL_1", label: "Custom label 1" }, { id: "CUSTOM_LABEL_2", label: "Custom label 2" }, { id: "CUSTOM_LABEL_3", label: "Custom label 3" }, { id: "CUSTOM_LABEL_4", label: "Custom label 4" },
];
type Img = { id: string; name: string; url: string; width: number | null; height: number | null };

export function ShoppingBuilder({ state }: { state: StudioState }) {
  const [kind, setKind] = useState<"PMAX" | "SHOPPING">("PMAX");
  const [name, setName] = useState("");
  const [budget, setBudget] = useState<number | null>(1000);
  const [bidding, setBidding] = useState<"MAXIMIZE_CONVERSION_VALUE" | "TARGET_ROAS" | "MAXIMIZE_CONVERSIONS" | "TARGET_CPA">("MAXIMIZE_CONVERSION_VALUE");
  const [roas, setRoas] = useState<number | null>(4);
  const [cpa, setCpa] = useState<number | null>(500);
  const [filters, setFilters] = useState<ListingGroupFilter[]>([]);
  const [priority, setPriority] = useState<0 | 1 | 2>(0);
  const [negatives, setNegatives] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("Main asset group");
  const [business, setBusiness] = useState("");
  const [url, setUrl] = useState("");
  const [heads, setHeads] = useState<string[]>([]);
  const [longs, setLongs] = useState<string[]>([]);
  const [descs, setDescs] = useState<string[]>([]);
  const [imgs, setImgs] = useState<string[]>([]);
  const [logo, setLogo] = useState("");
  const [themes, setThemes] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [lists, setLists] = useState<string[]>([]);
  const [brandEx, setBrandEx] = useState<string[]>([]);
  const [expand, setExpand] = useState(true);
  const [library, setLibrary] = useState<Img[]>([]);
  const [remote, setRemote] = useState<GoogleUserListItem[]>([]);
  const [preview, setPreview] = useState<{ summary: string[]; worst: number; sim: boolean; problems: string[] } | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    void listImageAssetsAction().then(setLibrary).catch(() => undefined);
    void listAudiencesAction().then((r) => setRemote(r.remote.filter((x) => x.ready))).catch(() => undefined);
  }, []);

  const spec = () => ({
    kind, name: name.trim(), budgetDailyInr: budget ?? 0, bidding, targetRoas: bidding === "TARGET_ROAS" ? roas ?? undefined : undefined, targetCpaInr: bidding === "TARGET_CPA" ? cpa ?? undefined : undefined,
    geoTargetIds: ["2356"], languageIds: ["1000", "1023"], listingGroupFilters: filters.filter((f) => f.value.trim()),
    ...(kind === "PMAX"
      ? { pmax: { assetGroupName: groupName, businessName: business, finalUrl: url, headlines: heads, longHeadlines: longs, descriptions: descs, imageAssetIds: imgs, logoAssetId: logo || undefined }, advanced: { searchThemes: themes, audienceSignals: { userListIds: lists, interests }, brandExclusions: brandEx, finalUrlExpansion: expand } }
      : { priority, negatives: negatives.map((t) => ({ text: t.toLowerCase(), matchType: "BROAD" as const })) }),
  });

  function runPreview() {
    setErr(null);
    start(async () => {
      const r = await previewShoppingAction(spec());
      if (!r.ok) { setErr(r.error); toast.error(r.error); return; }
      setPreview({ summary: r.summary, worst: r.worstCaseInr, sim: r.simulated, problems: r.problems });
    });
  }
  async function create(live: boolean) {
    if (!preview) return;
    setBusy(true);
    const r = await createShoppingAction({ spec: spec(), live, confirmedWorstCaseInr: preview.worst, confirmLive: live ? "LAUNCH" : undefined });
    setBusy(false);
    if (!r.ok) { toast.error(r.error); setErr(r.error); setPreview(null); return; }
    setPreview(null); setDone(r.paused ? "Campaign created, paused. Switch it on from Campaigns when you are ready." : "Campaign created and live.");
    toast.success("Campaign created.");
  }

  if (done) return (
    <div className="mx-auto max-w-lg rounded-xl border border-border bg-card p-6 text-center shadow-sm"><h2 className="text-lg font-semibold">Done</h2><p className="mt-2 text-sm text-muted">{done}</p><Link href="/campaigns" className="mt-4 inline-block rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-accentFg">View campaigns</Link></div>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {state.demo && <SimulatedBadge />}
      <Tabs label="Campaign type" value={kind} onChange={(v) => setKind(v as "PMAX" | "SHOPPING")} items={[{ id: "PMAX", label: "Performance Max" }, { id: "SHOPPING", label: "Standard Shopping" }]} />
      <p className="text-sm text-muted">{kind === "PMAX" ? "Performance Max: one campaign that shows your products across Google (Search, Shopping, YouTube, Gmail). Google does the targeting." : "Standard Shopping: product listings with photo and price in Google results. You control which products and the priority."}</p>

      <SectionCard id="basics" number={1} title="Basics & budget" complete={!!name.trim() && !!budget}>
        <Field label="Campaign name" htmlFor="s-name"><Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></Field>
        <Field label="Daily budget" htmlFor="s-budget" hint={`Safety limit Rs ${state.maxDailyBudgetInr.toLocaleString("en-IN")} a day.`}><MoneyInput id="s-budget" label="Daily budget" value={budget} onChange={setBudget} min={100} cap={state.maxDailyBudgetInr} /></Field>
        <Field label="How should Google bid?" htmlFor="s-bid">
          <Select id="s-bid" value={bidding} onChange={(e) => setBidding(e.target.value as typeof bidding)}>
            <option value="MAXIMIZE_CONVERSION_VALUE">Get the most sales value</option><option value="TARGET_ROAS">Aim for a return on ad spend (ROAS)</option>
            <option value="MAXIMIZE_CONVERSIONS">Get the most sales</option><option value="TARGET_CPA">Aim for a cost per sale</option>
          </Select>
        </Field>
        {bidding === "TARGET_ROAS" && <Field label="Target ROAS" htmlFor="s-roas" hint="4 means Rs 4 of sales for each Rs 1 of ads."><Input id="s-roas" type="number" min={0.1} step={0.1} value={roas ?? ""} onChange={(e) => setRoas(e.target.value ? Number(e.target.value) : null)} /></Field>}
        {bidding === "TARGET_CPA" && <Field label="Target cost per sale" htmlFor="s-cpa"><MoneyInput id="s-cpa" label="Target cost per sale" value={cpa} onChange={setCpa} /></Field>}
        {kind === "SHOPPING" && (
          <Field label="Priority" htmlFor="s-prio" hint="If two Shopping campaigns sell the same product, the higher priority one is used first.">
            <Select id="s-prio" value={priority} onChange={(e) => setPriority(Number(e.target.value) as 0 | 1 | 2)}><option value={0}>Low</option><option value={1}>Medium</option><option value={2}>High</option></Select>
          </Field>
        )}
      </SectionCard>

      <SectionCard id="products" number={2} title="Which products" description="Leave empty to include every product in Merchant Center." complete>
        {filters.map((f, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto_auto] items-end gap-2">
            <div><label className="text-xs text-muted" htmlFor={`f-d-${i}`}>Filter by</label><Select id={`f-d-${i}`} value={f.dimension} onChange={(e) => setFilters(filters.map((x, j) => (j === i ? { ...x, dimension: e.target.value as ListingGroupFilter["dimension"] } : x)))}>{DIMS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</Select></div>
            <div><label className="text-xs text-muted" htmlFor={`f-v-${i}`}>Value</label><Input id={`f-v-${i}`} value={f.value} onChange={(e) => setFilters(filters.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} placeholder="e.g. Ranger" /></div>
            <div className="flex items-center gap-1.5 pb-2 text-xs"><Switch label={`Filter ${i + 1}: include`} checked={f.include} onChange={(v) => setFilters(filters.map((x, j) => (j === i ? { ...x, include: v } : x)))} /><span>{f.include ? "Include" : "Exclude"}</span></div>
            <Button variant="ghost" aria-label={`Remove filter ${i + 1}`} className="px-2" onClick={() => setFilters(filters.filter((_, j) => j !== i))}><X size={14} aria-hidden /></Button>
          </div>
        ))}
        <Button variant="secondary" disabled={filters.length >= 20} onClick={() => setFilters([...filters, { dimension: "BRAND", value: "", include: true }])}><Plus size={14} aria-hidden /> Add product filter</Button>
        {kind === "SHOPPING" && <TagInput showLabel label="Words to block (negative keywords)" value={negatives} onChange={setNegatives} maxLength={80} placeholder="free, used..." />}
      </SectionCard>

      {kind === "PMAX" && (
        <>
          <SectionCard id="assets" number={3} title="Asset group" description="The text and images Google mixes into your ads." complete={heads.length >= 3 && longs.length >= 1 && descs.length >= 2 && imgs.length >= 1 && !!business && !!url}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Asset group name" htmlFor="a-name"><Input id="a-name" value={groupName} onChange={(e) => setGroupName(e.target.value)} /></Field>
              <Field label="Business name" htmlFor="a-biz" hint="Up to 25 characters."><Input id="a-biz" maxLength={25} value={business} onChange={(e) => setBusiness(e.target.value)} /></Field>
            </div>
            <Field label="Page people land on" htmlFor="a-url"><Input id="a-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourstore.in" /></Field>
            <TagInput showLabel label="Headlines (3 to 15, up to 30 characters)" value={heads} onChange={setHeads} max={15} maxLength={30} />
            <TagInput showLabel label="Long headlines (1 to 5, up to 90 characters)" value={longs} onChange={setLongs} max={5} maxLength={90} />
            <TagInput showLabel label="Descriptions (2 to 5, up to 90 characters)" value={descs} onChange={setDescs} max={5} maxLength={90} />
            <fieldset>
              <legend className="text-sm font-medium">Images from your library (pick at least one)</legend>
              {library.length === 0 ? <p className="text-xs text-muted">No images yet. <Link href="/creative-manager/assets" className="text-accent underline">Upload some in Creatives</Link>.</p> : (
                <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {library.map((im) => {
                    const on = imgs.includes(im.id);
                    return (
                      <li key={im.id}>
                        <button type="button" aria-pressed={on} aria-label={`${on ? "Remove" : "Use"} image ${im.name}`} onClick={() => setImgs(on ? imgs.filter((x) => x !== im.id) : [...imgs, im.id].slice(0, 20))} className={cn("block w-full overflow-hidden rounded-lg border-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", on ? "border-accent" : "border-border")}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={im.url} alt={im.name} className="aspect-square w-full object-cover" loading="lazy" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {library.length > 0 && <Field label="Logo (optional)" htmlFor="a-logo" className="mt-3"><Select id="a-logo" value={logo} onChange={(e) => setLogo(e.target.value)}><option value="">No logo</option>{library.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>}
            </fieldset>
          </SectionCard>
          <SectionCard id="signals" number={4} title="Search themes & audience hints" description="Optional nudges that help Google find buyers faster." complete defaultOpen={false}>
            <TagInput showLabel label="Search themes (up to 25): what your buyers search for" value={themes} onChange={setThemes} max={25} maxLength={80} placeholder="trail running shoes" />
            <TagInput showLabel label="Interests of your buyers" value={interests} onChange={setInterests} max={20} maxLength={60} placeholder="Fitness, Outdoors" />
            {remote.length > 0 && (
              <fieldset><legend className="text-sm font-medium">Your audiences as a hint</legend>
                {remote.map((u) => <label key={u.userListId} className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={lists.includes(u.userListId)} onChange={(e) => setLists(e.target.checked ? [...lists, u.userListId] : lists.filter((x) => x !== u.userListId))} />{u.name}</label>)}
              </fieldset>
            )}
            <TagInput showLabel label="Brands to keep out (brand exclusions)" value={brandEx} onChange={setBrandEx} max={100} maxLength={80} placeholder="Competitor names" />
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <div><p className="text-sm font-medium">Let Google send people to other pages of your site</p><p className="text-xs text-muted">Called final URL expansion. It can find better pages, but you give up some control.</p></div>
              <Switch label="Final URL expansion" checked={expand} onChange={setExpand} />
            </div>
          </SectionCard>
        </>
      )}

      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      <div className="flex items-center gap-3"><Button onClick={runPreview} disabled={pending || !state.canWrite || !name.trim() || !budget}>{pending ? "Checking..." : "Preview before launch"}</Button>{!state.canWrite && <span className="text-xs text-warning">You need Marketer access.</span>}</div>

      <PreviewConfirm open={!!preview} onClose={() => setPreview(null)} onConfirm={({ live }) => create(live)} busy={busy} title="Preview before launch" summary={preview?.summary ?? []} worstCaseInr={preview?.worst} allowLive simulated={preview?.sim} warnings={preview?.problems} />
    </div>
  );
}
