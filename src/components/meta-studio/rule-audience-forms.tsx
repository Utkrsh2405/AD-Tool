"use client";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { Field, PreviewConfirm, TagInput } from "@/components/studio";
import { createCatalogAudienceAction, createEngagementAudienceAction, createWebsiteAudienceAction } from "@/server/meta-studio/audiences";
import type { Res } from "@/server/meta-studio/types";

function Retention({ id, value, onChange }: { id: string; value: number; onChange: (n: number) => void }) {
  return (
    <Field label="How far back to look (days)" htmlFor={id} hint="People drop out of the audience after this many days. Meta allows up to 180.">
      <div className="flex items-center gap-3">
        <input id={id} type="range" min={1} max={180} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-2 flex-1 accent-[hsl(var(--accent))]" aria-valuetext={`${value} days`} />
        <span className="w-16 text-right text-sm tabular-nums">{value} days</span>
      </div>
    </Field>
  );
}

function useSubmit(simulated: boolean, onDone: () => void) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go(fn: () => Promise<Res<{ defId: string; simulated: boolean }>>, okMsg: string) {
    setBusy(true); setError(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) { setError(r.error); toast.error(r.error); setOpen(false); return false; }
    setOpen(false);
    toast.success(r.data.simulated || simulated ? `${okMsg} (simulated)` : okMsg);
    onDone();
    return true;
  }
  return { open, setOpen, busy, error, go };
}

export function WebsiteAudienceForm({ accountId, simulated, pixelId, onDone }: { accountId: string; simulated: boolean; pixelId: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [rule, setRule] = useState<"ALL_VISITORS" | "URL_CONTAINS" | "EVENT">("ALL_VISITORS");
  const [url, setUrl] = useState("");
  const [event, setEvent] = useState("AddToCart");
  const [notBought, setNotBought] = useState(true);
  const [days, setDays] = useState(30);
  const s = useSubmit(simulated, onDone);
  const input = () => ({
    name,
    rule: rule === "ALL_VISITORS" ? { type: "ALL_VISITORS" as const } : rule === "URL_CONTAINS" ? { type: "URL_CONTAINS" as const, value: url } : { type: "EVENT" as const, eventName: event, urlContains: url || undefined },
    excludeEvent: rule === "EVENT" && notBought && event !== "Purchase" ? { eventName: "Purchase" } : undefined,
    retentionDays: days,
  });
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div><h3 className="text-base font-semibold">Website visitors</h3><p className="text-sm text-muted">People who visited your store. Uses your Meta Pixel (a small tracker on your website).</p></div>
      {!pixelId && <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">No Meta Pixel is linked to this ad account yet, so Meta cannot see your visitors. Link one in Settings first.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Audience name" htmlFor="wa-name"><Input id="wa-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Cart abandoners 14 days" /></Field>
        <Field label="Who counts?" htmlFor="wa-rule">
          <Select id="wa-rule" value={rule} onChange={(e) => setRule(e.target.value as typeof rule)}>
            <option value="ALL_VISITORS">Everyone who visited</option><option value="URL_CONTAINS">Visited a certain page</option><option value="EVENT">Did something (added to cart, bought...)</option>
          </Select>
        </Field>
        {rule === "EVENT" && (
          <Field label="What they did" htmlFor="wa-event"><Select id="wa-event" value={event} onChange={(e) => setEvent(e.target.value)}>
            <option value="ViewContent">Looked at a product</option><option value="AddToCart">Added to cart</option><option value="InitiateCheckout">Started checkout</option><option value="Purchase">Bought something</option>
          </Select></Field>
        )}
        {rule !== "ALL_VISITORS" && <Field label={rule === "EVENT" ? "Only on pages containing" : "Page address contains"} htmlFor="wa-url" optional={rule === "EVENT"} hint="For example /collections/sale"><Input id="wa-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="/collections/sale" /></Field>}
      </div>
      {rule === "EVENT" && event !== "Purchase" && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={notBought} onChange={(e) => setNotBought(e.target.checked)} /> Leave out people who then bought</label>}
      <Retention id="wa-days" value={days} onChange={setDays} />
      {s.error && <p role="alert" className="text-sm text-danger">{s.error}</p>}
      <div className="flex justify-end"><Button disabled={name.trim().length < 2 || !pixelId} onClick={() => s.setOpen(true)}>Review</Button></div>
      <PreviewConfirm open={s.open} onClose={() => s.setOpen(false)} busy={s.busy} simulated={simulated} safeLabel="Create audience" title="Create this audience?"
        onConfirm={async () => { await s.go(() => createWebsiteAudienceAction(accountId, input()), "Audience created"); }}
        summary={[`"${name}": ${rule === "ALL_VISITORS" ? "everyone who visited your website" : rule === "URL_CONTAINS" ? `people who visited pages containing "${url}"` : `people who did "${event}"${url ? ` on pages containing "${url}"` : ""}`}.`, `Looks back ${days} days.`, "It starts filling up from now. Meta cannot see visits from before the Pixel was installed."]} />
    </Card>
  );
}

export function EngagementAudienceForm({ accountId, simulated, pageId, onDone }: { accountId: string; simulated: boolean; pageId: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<"FACEBOOK_PAGE" | "INSTAGRAM" | "VIDEO" | "LEAD_FORM">("INSTAGRAM");
  const [event, setEvent] = useState("ANYONE");
  const [igId, setIgId] = useState(simulated ? "demo-ig-1001" : "");
  const [page, setPage] = useState(pageId);
  const [ids, setIds] = useState<string[]>([]);
  const [days, setDays] = useState(90);
  const s = useSubmit(simulated, onDone);
  const events: Record<typeof type, [string, string][]> = {
    FACEBOOK_PAGE: [["ANYONE", "Anyone who visited or engaged"], ["POST_ENGAGED", "Liked, commented or shared a post"], ["MESSAGED", "Sent a message"], ["SAVED", "Saved a post"]],
    INSTAGRAM: [["ANYONE", "Anyone who engaged"], ["POST_ENGAGED", "Liked, commented or shared a post"], ["MESSAGED", "Sent a message"], ["SAVED", "Saved a post"], ["FOLLOWERS", "Followers"]],
    VIDEO: [["3S", "Watched 3 seconds"], ["10S", "Watched 10 seconds"], ["25PCT", "Watched 25%"], ["50PCT", "Watched 50%"], ["75PCT", "Watched 75%"], ["95PCT", "Watched 95%"]],
    LEAD_FORM: [["OPENED", "Opened the form"], ["SUBMITTED", "Filled it in"], ["OPENED_NOT_SUBMITTED", "Opened but did not finish"]],
  };
  const input = () => {
    const base = { name, retentionDays: days };
    if (type === "FACEBOOK_PAGE") return { ...base, source: { type, pageId: page, event: event as "ANYONE" } };
    if (type === "INSTAGRAM") return { ...base, source: { type, instagramId: igId, event: event as "ANYONE" } };
    if (type === "VIDEO") return { ...base, source: { type, videoIds: ids, event: event as "3S" } };
    return { ...base, source: { type, formIds: ids, event: event as "OPENED" } };
  };
  const needsIds = type === "VIDEO" || type === "LEAD_FORM";
  const ready = name.trim().length >= 2 && (type === "FACEBOOK_PAGE" ? !!page : type === "INSTAGRAM" ? !!igId : ids.length > 0);
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div><h3 className="text-base font-semibold">Engaged people</h3><p className="text-sm text-muted">People who already interacted with your Instagram, Facebook page, videos or lead forms. They know you, so they often buy more.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Audience name" htmlFor="ea-name"><Input id="ea-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Instagram engagers 90 days" /></Field>
        <Field label="Where did they engage?" htmlFor="ea-type"><Select id="ea-type" value={type} onChange={(e) => { setType(e.target.value as typeof type); setEvent(events[e.target.value as typeof type][0][0]); setIds([]); }}>
          <option value="INSTAGRAM">Instagram account</option><option value="FACEBOOK_PAGE">Facebook page</option><option value="VIDEO">Videos</option><option value="LEAD_FORM">Lead forms</option>
        </Select></Field>
        <Field label="What did they do?" htmlFor="ea-event"><Select id="ea-event" value={event} onChange={(e) => setEvent(e.target.value)}>{events[type].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        {type === "FACEBOOK_PAGE" && <Field label="Facebook page ID" htmlFor="ea-page"><Input id="ea-page" value={page} onChange={(e) => setPage(e.target.value)} /></Field>}
        {type === "INSTAGRAM" && <Field label="Instagram account ID" htmlFor="ea-ig"><Input id="ea-ig" value={igId} onChange={(e) => setIgId(e.target.value)} /></Field>}
        {needsIds && <Field label={type === "VIDEO" ? "Video IDs" : "Lead form IDs"} htmlFor="ea-ids" hint="Type an ID and press Enter. You can find IDs in Ads Manager." className="sm:col-span-2"><TagInput id="ea-ids" label={type === "VIDEO" ? "Video IDs" : "Lead form IDs"} value={ids} onChange={setIds} max={20} /></Field>}
      </div>
      <Retention id="ea-days" value={days} onChange={setDays} />
      {s.error && <p role="alert" className="text-sm text-danger">{s.error}</p>}
      <div className="flex justify-end"><Button disabled={!ready} onClick={() => s.setOpen(true)}>Review</Button></div>
      <PreviewConfirm open={s.open} onClose={() => s.setOpen(false)} busy={s.busy} simulated={simulated} safeLabel="Create audience" title="Create this audience?"
        onConfirm={async () => { await s.go(() => createEngagementAudienceAction(accountId, input() as Parameters<typeof createEngagementAudienceAction>[1]), "Audience created"); }}
        summary={[`"${name}": ${events[type].find((e) => e[0] === event)?.[1].toLowerCase()} (${type.replace("_", " ").toLowerCase()}).`, `Looks back ${days} days.`]} />
    </Card>
  );
}

export function CatalogAudienceForm({ accountId, simulated, catalogs, onDone }: { accountId: string; simulated: boolean; catalogs: { id: string; name: string }[]; onDone: () => void }) {
  const [name, setName] = useState("");
  const [catalog, setCatalog] = useState(catalogs[0]?.id ?? "");
  const [event, setEvent] = useState<"VIEWED_NOT_PURCHASED" | "ADDED_NOT_PURCHASED" | "VIEWED" | "ADDED_TO_CART" | "PURCHASED">("ADDED_NOT_PURCHASED");
  const [days, setDays] = useState(14);
  const s = useSubmit(simulated, onDone);
  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div><h3 className="text-base font-semibold">Shoppers from your catalog</h3><p className="text-sm text-muted">People who looked at or added your products, but did not buy. Great for reminder ads.</p></div>
      {catalogs.length === 0 && <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">No Meta catalog is connected yet.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Audience name" htmlFor="ca-name"><Input id="ca-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Added to cart, not bought" /></Field>
        <Field label="Catalog" htmlFor="ca-cat"><Select id="ca-cat" value={catalog} onChange={(e) => setCatalog(e.target.value)}>{catalogs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Which shoppers?" htmlFor="ca-event" className="sm:col-span-2"><Select id="ca-event" value={event} onChange={(e) => setEvent(e.target.value as typeof event)}>
          <option value="ADDED_NOT_PURCHASED">Added to cart but did not buy</option><option value="VIEWED_NOT_PURCHASED">Looked at products but did not buy</option><option value="VIEWED">Looked at products</option><option value="ADDED_TO_CART">Added to cart</option><option value="PURCHASED">Bought</option>
        </Select></Field>
      </div>
      <Retention id="ca-days" value={days} onChange={setDays} />
      {s.error && <p role="alert" className="text-sm text-danger">{s.error}</p>}
      <div className="flex justify-end"><Button disabled={name.trim().length < 2 || !catalog} onClick={() => s.setOpen(true)}>Review</Button></div>
      <PreviewConfirm open={s.open} onClose={() => s.setOpen(false)} busy={s.busy} simulated={simulated} safeLabel="Create audience" title="Create this audience?"
        onConfirm={async () => { await s.go(() => createCatalogAudienceAction(accountId, { name, catalogDbId: catalog, event, retentionDays: days }), "Audience created"); }}
        summary={[`"${name}": shoppers from "${catalogs.find((c) => c.id === catalog)?.name}" who ${event.toLowerCase().replace(/_/g, " ")}.`, `Looks back ${days} days.`]} />
    </Card>
  );
}
