"use client";
import { Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ChipSelect, Field, MoneyInput, RepeatableList } from "@/components/studio";
import { cn } from "@/lib/utils";
import { META_CTAS } from "@/lib/campaigns/spec";
import { formatInr } from "@/lib/format";
import type { CreativeSpec } from "@/lib/campaigns/types";
import type { DaypartWindow, MetaConversionEvent, MetaPlacementList } from "@/lib/studio/meta-contract";
import type { BuilderData } from "@/server/meta-studio/loaders";
import { goalFor, type BidStrategy, type BuilderForm, type Objective } from "./build-spec";

export type SetForm = (p: Partial<BuilderForm>) => void;

const OBJECTIVES: { id: Objective; title: string; desc: string }[] = [
  { id: "SALES", title: "Sales", desc: "Get more orders on your store." },
  { id: "LEADS", title: "Leads", desc: "Collect enquiries and sign-ups." },
  { id: "TRAFFIC", title: "Traffic", desc: "Send more people to your website." },
  { id: "AWARENESS", title: "Awareness", desc: "Show your brand to as many people as possible." },
];

export function GoalSection({ f, set, data }: { f: BuilderForm; set: SetForm; data: BuilderData }) {
  return (
    <div className="space-y-4">
      <Field label="Campaign name" htmlFor="b-name" hint="Only you see this. Example: Diwali sale - catalog">
        <Input id="b-name" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} placeholder="Name your campaign" />
      </Field>
      <div role="radiogroup" aria-label="What is the goal?" className="grid gap-2 sm:grid-cols-2">
        {OBJECTIVES.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={f.objective === o.id} onClick={() => set({ objective: o.id })}
            className={cn("flex items-start gap-2 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", f.objective === o.id ? "border-accent bg-accent/5" : "border-border hover:bg-surface2")}>
            <span className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", f.objective === o.id ? "border-accent bg-accent text-accentFg" : "border-border")} aria-hidden>{f.objective === o.id && <Check size={10} />}</span>
            <span><span className="block font-medium">{o.title}</span><span className="block text-xs text-muted">{o.desc}</span></span>
          </button>
        ))}
      </div>
      {f.objective === "SALES" && (
        <Field label="How should products be chosen?" htmlFor="b-sales" hint="Advantage+ lets Meta choose who sees which product. Catalog ads show products from a product set.">
          <Select id="b-sales" value={f.salesType} onChange={(e) => set({ salesType: e.target.value as BuilderForm["salesType"] })}>
            <option value="MANUAL">Your own ads (images or videos)</option>
            <option value="ADVANTAGE_PLUS">Advantage+ shopping (Meta chooses automatically)</option>
            <option value="CATALOG">Catalog ads (products from a set)</option>
          </Select>
        </Field>
      )}
      {f.objective === "SALES" && f.salesType !== "MANUAL" && (
        <Field label="Product set" htmlFor="b-set" hint={f.salesType === "CATALOG" ? "Required. Only products in this set are advertised." : "Optional. Limit Advantage+ to these products."}>
          <Select id="b-set" value={f.productSetId} onChange={(e) => set({ productSetId: e.target.value })}>
            <option value="">{f.salesType === "CATALOG" ? "Choose a product set" : "All products"}</option>
            {data.productSets.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.memberCount})</option>)}
          </Select>
        </Field>
      )}
      <p className="text-xs text-muted">Meta will aim for: {goalFor(f.objective) === "OFFSITE_CONVERSIONS" ? "purchases or sign-ups on your website" : goalFor(f.objective) === "LANDING_PAGE_VIEWS" ? "people who actually open your page" : "the most people seeing your ad"}.</p>
    </div>
  );
}

const BID_HELP: Record<BidStrategy, string> = {
  LOWEST_COST: "Meta gets you as many results as it can for your budget. Easiest and a good start.",
  COST_CAP: "You set the average you are happy to pay per purchase. Meta tries to stay near it. Results may slow down.",
  BID_CAP: "You set the most Meta may bid in any single auction. Strictest control, but ads may not show if the cap is too low.",
  ROAS_FLOOR: "You set the lowest return you accept. Example 2.5 means Rs 2.50 back for every Rs 1 spent.",
};

export function BudgetSection({ f, set, data }: { f: BuilderForm; set: SetForm; data: BuilderData }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Budget type" htmlFor="b-btype" hint={f.budgetType === "DAILY" ? "Spend about this much each day." : "Spend this much in total over the dates you choose."}>
          <Select id="b-btype" value={f.budgetType} onChange={(e) => set({ budgetType: e.target.value as BuilderForm["budgetType"] })}><option value="DAILY">Daily budget</option><option value="LIFETIME">Total (lifetime) budget</option></Select>
        </Field>
        <Field label={f.budgetType === "DAILY" ? "Daily budget" : "Total budget"} htmlFor="b-amt" hint={`Safety limit for your workspace: ${formatInr(data.maxDaily)} a day.`}>
          <MoneyInput id="b-amt" label={f.budgetType === "DAILY" ? "Daily budget in rupees" : "Total budget in rupees"} value={f.budgetInr} onChange={(v) => set({ budgetInr: v })} min={f.budgetType === "DAILY" ? 50 : 0} cap={f.budgetType === "DAILY" ? data.maxDaily : undefined} />
        </Field>
      </div>
      <Field label="Where is the budget set?" htmlFor="b-level" hint={f.budgetLevel === "CBO" ? "Campaign budget: Meta moves money to the best ad sets for you." : "Ad set budgets: each ad set gets its own fixed amount."}>
        <Select id="b-level" value={f.budgetLevel} onChange={(e) => set({ budgetLevel: e.target.value as BuilderForm["budgetLevel"] })}><option value="CBO">One budget for the whole campaign (recommended)</option><option value="ABO">A separate budget for each ad set</option></Select>
      </Field>
      <Field label="How should Meta bid?" htmlFor="b-bid" hint={BID_HELP[f.bidStrategy]}>
        <Select id="b-bid" value={f.bidStrategy} onChange={(e) => set({ bidStrategy: e.target.value as BidStrategy })}>
          <option value="LOWEST_COST">Lowest cost (automatic)</option><option value="COST_CAP">Cost per result limit</option><option value="BID_CAP">Maximum bid</option><option value="ROAS_FLOOR">Minimum return on ad spend</option>
        </Select>
      </Field>
      {(f.bidStrategy === "COST_CAP" || f.bidStrategy === "BID_CAP") && (
        <Field label={f.bidStrategy === "COST_CAP" ? "Average cost per purchase you accept" : "Highest bid"} htmlFor="b-cap"><MoneyInput id="b-cap" label="Bid limit in rupees" value={f.bidCapInr} onChange={(v) => set({ bidCapInr: v })} min={1} capLabel="limit" /></Field>
      )}
      {f.bidStrategy === "ROAS_FLOOR" && (
        <Field label="Lowest return you accept" htmlFor="b-roas" hint="For example 2.5"><Input id="b-roas" inputMode="decimal" value={f.roasFloor ?? ""} onChange={(e) => { const n = Number(e.target.value.replace(/[^0-9.]/g, "")); set({ roasFloor: e.target.value && Number.isFinite(n) ? n : null }); }} /></Field>
      )}
    </div>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const hours = Array.from({ length: 25 }, (_, h) => h);
const hLabel = (h: number) => (h === 0 || h === 24 ? "12 am" : h < 12 ? `${h} am` : h === 12 ? "12 pm" : `${h - 12} pm`);

export function ScheduleSection({ f, set }: { f: BuilderForm; set: SetForm }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Start date" htmlFor="b-start" hint="Leave empty to start as soon as you switch it on." optional><Input id="b-start" type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Field>
        <Field label="End date" htmlFor="b-end" hint={f.budgetType === "LIFETIME" ? "Needed for a total budget." : "Leave empty to run until you pause."} optional={f.budgetType !== "LIFETIME"}><Input id="b-end" type="date" min={f.startDate || undefined} value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} /></Field>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Show ads only at certain hours (India time)</p>
        <p className="text-xs text-muted">Optional. Needs a total (lifetime) budget on Meta. Leave empty to show ads all day.</p>
        <RepeatableList<DaypartWindow> items={f.daypart} onChange={(daypart) => set({ daypart })} itemLabel="Time window" addLabel="Add a time window"
          makeItem={() => ({ days: [1, 2, 3, 4, 5], startMinute: 18 * 60, endMinute: 23 * 60 })}
          renderItem={(w, i, update) => (
            <div className="space-y-3">
              <ChipSelect multiple label={`Days for time window ${i + 1}`} options={DAYS.map((d, n) => ({ value: String(n), label: d }))} value={w.days.map(String)} onChange={(v) => update({ days: v.map(Number).sort() as DaypartWindow["days"] })} />
              <div className="grid grid-cols-2 gap-3">
                <Field label="From" htmlFor={`dp-s-${i}`}><Select id={`dp-s-${i}`} value={w.startMinute / 60} onChange={(e) => update({ startMinute: Number(e.target.value) * 60 })}>{hours.slice(0, 24).map((h) => <option key={h} value={h}>{hLabel(h)}</option>)}</Select></Field>
                <Field label="To" htmlFor={`dp-e-${i}`}><Select id={`dp-e-${i}`} value={w.endMinute / 60} onChange={(e) => update({ endMinute: Number(e.target.value) * 60 })}>{hours.slice(1).map((h) => <option key={h} value={h}>{hLabel(h)}</option>)}</Select></Field>
              </div>
              {w.endMinute <= w.startMinute && <p role="alert" className="text-xs text-danger">The end time must be after the start time.</p>}
            </div>
          )} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Count a sale if they clicked within" htmlFor="b-ac" hint="Attribution window: how long after an ad click a sale is credited to this ad.">
          <Select id="b-ac" value={f.attrClick} onChange={(e) => set({ attrClick: Number(e.target.value) as 1 | 7 })}><option value={1}>1 day</option><option value={7}>7 days</option></Select>
        </Field>
        <Field label="Also count people who only saw the ad" htmlFor="b-av" hint="View-through: sales by people who saw but did not click.">
          <Select id="b-av" value={f.attrView} onChange={(e) => set({ attrView: Number(e.target.value) as 0 | 1 })}><option value={1}>Yes, within 1 day</option><option value={0}>No</option></Select>
        </Field>
      </div>
    </div>
  );
}

const PLACE_OPTS: { key: keyof MetaPlacementList; label: string; opts: [string, string][] }[] = [
  { key: "facebook", label: "Facebook", opts: [["feed", "Feed"], ["video_feeds", "Video feeds"], ["marketplace", "Marketplace"], ["story", "Stories"], ["facebook_reels", "Reels"], ["search", "Search"], ["right_hand_column", "Right column"], ["instream_video", "In-stream video"]] },
  { key: "instagram", label: "Instagram", opts: [["stream", "Feed"], ["story", "Stories"], ["reels", "Reels"], ["explore", "Explore"], ["explore_home", "Explore home"], ["profile_feed", "Profile feed"], ["shop", "Shop"]] },
  { key: "audienceNetwork", label: "Partner apps (Audience Network)", opts: [["classic", "Apps and sites"], ["rewarded_video", "Rewarded video"]] },
  { key: "messenger", label: "Messenger", opts: [["story", "Stories"], ["inbox", "Inbox"]] },
];

export function PlacementsSection({ f, set }: { f: BuilderForm; set: SetForm }) {
  const none = !f.placementsAuto && Object.values(f.placements).every((v) => !v || v.length === 0);
  return (
    <div className="space-y-4">
      <Switch checked={f.placementsAuto} onChange={(v) => set({ placementsAuto: v })} label="Let Meta choose where ads show (recommended)" />
      <p className="text-xs text-muted">{f.placementsAuto ? "Meta moves your budget to wherever ads work best across Facebook, Instagram and more." : "Pick exactly where ads can appear. Fewer places usually means higher cost per result."}</p>
      {!f.placementsAuto && (
        <div className="space-y-4">
          {PLACE_OPTS.map((p) => (
            <div key={p.key} className="space-y-1.5">
              <p className="text-sm font-medium">{p.label}</p>
              <ChipSelect multiple label={`${p.label} placements`} options={p.opts.map(([value, label]) => ({ value, label }))}
                value={(f.placements[p.key] as string[] | undefined) ?? []} onChange={(v) => set({ placements: { ...f.placements, [p.key]: v } as MetaPlacementList })} />
            </div>
          ))}
          {none && <p role="alert" className="text-xs text-danger">Pick at least one place, or switch back to automatic.</p>}
        </div>
      )}
    </div>
  );
}

const ctaLabel = (c: string) => c.charAt(0) + c.slice(1).toLowerCase().replace(/_/g, " ");
const EVENTS: [MetaConversionEvent, string][] = [["PURCHASE", "Purchase"], ["ADD_TO_CART", "Add to cart"], ["INITIATE_CHECKOUT", "Started checkout"], ["VIEW_CONTENT", "Viewed a product"], ["LEAD", "Lead"], ["COMPLETE_REGISTRATION", "Sign-up"]];

export function CreativeSection({ f, set, data }: { f: BuilderForm; set: SetForm; data: BuilderData }) {
  const has = (id: string) => f.creatives.some((c) => c.assetId === id);
  const toggle = (id: string, name: string) => {
    if (has(id)) return set({ creatives: f.creatives.filter((c) => c.assetId !== id) });
    const first = f.creatives[0];
    set({ creatives: [...f.creatives, { assetId: id, name, primaryText: first?.primaryText ?? "", headline: first?.headline ?? "", description: first?.description ?? "", cta: first?.cta ?? "SHOP_NOW", landingUrl: first?.landingUrl ?? "" }] });
  };
  const patch = (i: number, p: Partial<CreativeSpec>) => set({ creatives: f.creatives.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  return (
    <div className="space-y-4">
      {data.assets.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface2 p-3 text-sm text-muted">Your Creatives library is empty. Add images or videos in <a className="text-accent underline" href="/creative-manager/assets">Creatives</a>, then come back.</p>
      ) : (
        <div role="group" aria-label="Pick images or videos" className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
          {data.assets.slice(0, 60).map((a) => (
            <button key={a.id} type="button" role="checkbox" aria-checked={has(a.id)} aria-label={`${has(a.id) ? "Remove" : "Use"} ${a.name}`} onClick={() => toggle(a.id, a.name)}
              className={cn("relative aspect-square overflow-hidden rounded-lg border-2 bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", has(a.id) ? "border-accent" : "border-transparent hover:border-border")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {a.kind === "IMAGE" ? <img src={a.url} alt="" className="h-full w-full object-cover" loading="lazy" /> : <span className="flex h-full items-center justify-center p-1 text-xs text-muted">Video: {a.name}</span>}
              {has(a.id) && <span className="absolute right-1 top-1 rounded-full bg-accent p-0.5 text-accentFg" aria-hidden><Check size={12} /></span>}
            </button>
          ))}
        </div>
      )}
      {f.creatives.map((c, i) => (
        <div key={c.assetId} className="space-y-3 rounded-lg border border-border p-3">
          <p className="text-sm font-medium">Ad {i + 1}: {c.name ?? "Creative"}</p>
          <Field label="Main text" htmlFor={`cr-pt-${i}`}><textarea id={`cr-pt-${i}`} rows={3} maxLength={2000} value={c.primaryText} onChange={(e) => patch(i, { primaryText: e.target.value })} className="w-full rounded-lg border border-border bg-card p-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Headline" htmlFor={`cr-h-${i}`}><Input id={`cr-h-${i}`} value={c.headline} maxLength={255} onChange={(e) => patch(i, { headline: e.target.value })} /></Field>
            <Field label="Button" htmlFor={`cr-c-${i}`}><Select id={`cr-c-${i}`} value={c.cta} onChange={(e) => patch(i, { cta: e.target.value })}>{META_CTAS.map((x) => <option key={x} value={x}>{ctaLabel(x)}</option>)}</Select></Field>
            <Field label="Page people land on" htmlFor={`cr-u-${i}`} className="sm:col-span-2"><Input id={`cr-u-${i}`} type="url" inputMode="url" value={c.landingUrl} onChange={(e) => patch(i, { landingUrl: e.target.value })} placeholder="https://yourstore.com/collections/sale" /></Field>
          </div>
        </div>
      ))}
      {f.creatives.length > 1 && <button type="button" className="text-sm text-accent hover:underline" onClick={() => { const a = f.creatives[0]; set({ creatives: f.creatives.map((c) => ({ ...c, primaryText: a.primaryText, headline: a.headline, description: a.description, cta: a.cta, landingUrl: a.landingUrl })) }); }}>Copy ad 1 text to all ads</button>}
      <Switch checked={f.dynamicCreative} onChange={(v) => set({ dynamicCreative: v })} label="Dynamic creative: let Meta mix your images and texts" />
      <div className="space-y-2">
        <p className="text-sm font-medium">Tracking tags (UTM)</p>
        <p className="text-xs text-muted">Added to your links so Google Analytics and AdPilot know which ad brought each order.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["source", "medium", "campaign", "content"] as const).map((k) => (
            <Field key={k} label={`UTM ${k}`} htmlFor={`utm-${k}`}><Input id={`utm-${k}`} value={f.utm[k] ?? ""} onChange={(e) => set({ utm: { ...f.utm, [k]: e.target.value } })} /></Field>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Meta Pixel ID" htmlFor="b-pixel" hint="Counts purchases on your site."><Input id="b-pixel" value={f.pixelId} onChange={(e) => set({ pixelId: e.target.value })} /></Field>
        <Field label="Facebook page ID" htmlFor="b-page"><Input id="b-page" value={f.pageId} onChange={(e) => set({ pageId: e.target.value })} /></Field>
        <Field label="What counts as a result" htmlFor="b-event"><Select id="b-event" value={f.conversionEvent} onChange={(e) => set({ conversionEvent: e.target.value as MetaConversionEvent })} disabled={f.objective !== "SALES"}>{EVENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      </div>
    </div>
  );
}
