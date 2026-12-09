"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useRun } from "@/components/settings/use-run";
import { formatInr } from "@/lib/format";
import { PRODUCT_AUDIENCES, ROTATION, type CampaignManagerConfig } from "@/lib/campaign-manager/config";
import { saveCmSectionAction, type CmSection } from "@/server/campaign-manager/config/actions";

export interface AudienceRow { id: string; name: string; platform: string; kind: string; simulated: boolean }
export interface UtmRow { id: string; name: string; platform: string | null; source: string; medium: string; campaign: string; isDefault: boolean }
export interface ChannelRow { key: string; orders: number; revenue: number }
export interface GeoRow { state: string; orders: number; revenue: number }

const WINDOWS: Record<CampaignManagerConfig["attributionWindow"], string> = {
  "1d_click": "1 day after click", "7d_click": "7 days after click", "7d_click_1d_view": "7 days after click, 1 day after view", "28d_click": "28 days after click",
};
const ROT: Record<(typeof ROTATION)[number], string> = { OFF: "Off", WEEKLY: "Every week", FORTNIGHTLY: "Every 2 weeks", MONTHLY: "Every month" };
const channelLabel = (k: string) => k.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase());

function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <Card className="space-y-3" aria-labelledby={`${id}-h`}>
      <div>
        <h2 id={`${id}-h`} className="text-base font-semibold">{title}</h2>
        {intro && <p className="mt-1 text-sm text-muted">{intro}</p>}
      </div>
      {children}
    </Card>
  );
}

export function ConfigForm({ cfg, canEdit, audiences, utm, channels, geo, funnel }: {
  cfg: CampaignManagerConfig; canEdit: boolean; audiences: AudienceRow[]; utm: UtmRow[]; channels: ChannelRow[]; geo: GeoRow[]; funnel: ReactNode;
}) {
  const { pending, run } = useRun();
  const [logo, setLogo] = useState(cfg.logoUrl);
  const [targeting, setTargeting] = useState(cfg.defaultTargeting);
  const [win, setWin] = useState(cfg.attributionWindow);
  const [rot, setRot] = useState(cfg.textRotation);
  const [filters, setFilters] = useState(cfg.defaultFilters);
  const [exAud, setExAud] = useState(new Set(cfg.excludedAudienceIds));
  const [exCh, setExCh] = useState(new Set(cfg.excludedSalesChannels));
  const [other, setOther] = useState("");
  const save = (s: CmSection, v: unknown) => run(() => saveCmSectionAction(s, v));
  const SaveBtn = ({ s, v }: { s: CmSection; v: unknown }) => canEdit
    ? <Button disabled={pending} onClick={() => save(s, v)}>Save</Button>
    : <p className="text-xs text-muted">Only admins can change this.</p>;
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); setter(n); };
  const channelKeys = [...new Set([...channels.map((c) => c.key), ...exCh])];

  return (
    <div className="space-y-5">
      <Section id="logo" title="Brand logo" intro="Used on reports and ad previews. Paste a secure image link (https). To upload a file instead, add it in the Creative library and copy its link.">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-sm">Logo link
            <Input value={logo} disabled={!canEdit} onChange={(e) => setLogo(e.target.value)} placeholder="https://yourbrand.in/logo.png" inputMode="url" />
          </label>
          {logo && /^https:\/\//.test(logo) && /* eslint-disable-next-line @next/next/no-img-element */ <img src={logo} alt="Your brand logo preview" className="h-12 max-w-[8rem] rounded border border-border bg-surface2 object-contain p-1" />}
          <SaveBtn s="logo" v={{ logoUrl: logo.trim() }} />
        </div>
      </Section>

      <Section id="tgt" title="Default audience by product type" intro="Pre-fills gender and age when you create ads for a product group. You can still change it on each campaign.">
        <div className="space-y-2">
          {PRODUCT_AUDIENCES.map((p) => {
            const t = targeting[p];
            const up = (patch: Partial<typeof t>) => setTargeting((s) => ({ ...s, [p]: { ...s[p], ...patch } }));
            return (
              <div key={p} className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
                <p className="col-span-2 text-sm font-medium sm:col-span-1">{p} products</p>
                <label className="flex flex-col gap-1 text-xs text-muted">Show to
                  <Select disabled={!canEdit} value={t.gender} onChange={(e) => up({ gender: e.target.value as typeof t.gender })} aria-label={`${p} products: gender`}>
                    <option value="ALL">Everyone</option><option value="FEMALE">Women</option><option value="MALE">Men</option>
                  </Select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted">Age from
                  <Input type="number" min={13} max={65} disabled={!canEdit} value={t.ageMin} onChange={(e) => up({ ageMin: Number(e.target.value) })} aria-label={`${p} products: minimum age`} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted">Age to
                  <Input type="number" min={13} max={65} disabled={!canEdit} value={t.ageMax} onChange={(e) => up({ ageMax: Number(e.target.value) })} aria-label={`${p} products: maximum age`} />
                </label>
              </div>
            );
          })}
        </div>
        <SaveBtn s="targeting" v={{ defaultTargeting: targeting }} />
      </Section>

      <Section id="utm" title="UTM tracking templates" intro="UTM tags tell Google Analytics which ad a visitor came from. Templates are set up when you launch a campaign.">
        {utm.length === 0 ? <p className="text-sm text-muted">No templates saved yet. Your launches use a sensible default.</p> : (
          <ul className="space-y-1 text-sm">
            {utm.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-1.5">
                <span className="font-medium">{u.name}</span>{u.isDefault && <Badge tone="success">Default</Badge>}
                <span className="text-xs text-muted">{u.platform ?? "All channels"} · source {u.source} · medium {u.medium} · campaign {u.campaign}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/campaigns/new" className="text-sm font-medium text-accent underline-offset-2 hover:underline">Edit templates in the campaign launcher</Link>
      </Section>

      <Section id="attr" title="Attribution window" intro="Which sales we credit to an ad.">
        <div className="flex flex-wrap items-end gap-3">
          <Select disabled={!canEdit} value={win} onChange={(e) => setWin(e.target.value as typeof win)} aria-label="Attribution window" className="max-w-sm">
            {Object.entries(WINDOWS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <SaveBtn s="attribution" v={{ attributionWindow: win }} />
        </div>
        <p className="text-xs text-muted">For now this only labels your reports. Numbers already collected keep the window they were stored with.</p>
      </Section>

      <Section id="rot" title="Ad text rotation" intro="How often AdPilot should suggest swapping headline and text variants to fight ad fatigue.">
        <div className="flex flex-wrap items-end gap-3">
          <Select disabled={!canEdit} value={rot} onChange={(e) => setRot(e.target.value as typeof rot)} aria-label="Ad text rotation frequency" className="max-w-xs">
            {ROTATION.map((r) => <option key={r} value={r}>{ROT[r]}</option>)}
          </Select>
          <SaveBtn s="rotation" v={{ textRotation: rot }} />
        </div>
        <p className="text-xs text-muted">Saved as your preference. Automatic rotation is not switched on yet, so no live ads are changed.</p>
      </Section>

      <Section id="flt" title="Default campaign filters" intro="What you see first on each channel's campaign list.">
        <div className="grid gap-3 sm:grid-cols-2">
          {(["META", "GOOGLE"] as const).map((ch) => (
            <div key={ch} className="space-y-2 rounded-lg border border-border p-3">
              <p className="text-sm font-medium">{ch === "META" ? "Meta" : "Google"}</p>
              <Select disabled={!canEdit} value={filters[ch].status} aria-label={`${ch === "META" ? "Meta" : "Google"} default status`} onChange={(e) => setFilters((f) => ({ ...f, [ch]: { ...f[ch], status: e.target.value as "ALL" } }))}>
                <option value="ALL">All campaigns</option><option value="ACTIVE">Only active</option><option value="PAUSED">Only paused</option>
              </Select>
              <Input disabled={!canEdit} value={filters[ch].search} maxLength={80} placeholder="Name contains (optional)" aria-label={`${ch === "META" ? "Meta" : "Google"} default name filter`} onChange={(e) => setFilters((f) => ({ ...f, [ch]: { ...f[ch], search: e.target.value } }))} />
            </div>
          ))}
        </div>
        <SaveBtn s="filters" v={{ defaultFilters: filters }} />
      </Section>

      <Section id="aud" title="Audience exclusions" intro="Audiences you tick here are suggested as excluded when you build new campaigns (for example, existing buyers).">
        {audiences.length === 0 ? <p className="text-sm text-muted">No saved audiences yet. Create them in the Meta or Google studio and they will appear here.</p> : (
          <ul className="max-h-64 space-y-1 overflow-auto">
            {audiences.map((a) => (
              <li key={a.id}>
                <label className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface2">
                  <input type="checkbox" disabled={!canEdit} checked={exAud.has(a.id)} onChange={() => toggle(exAud, setExAud, a.id)} className="h-4 w-4 accent-[hsl(var(--accent))]" />
                  <span className="min-w-0 truncate">{a.name}</span>
                  <span className="text-xs text-muted">{a.platform === "META" ? "Meta" : "Google"}{a.simulated ? " · demo" : ""}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <SaveBtn s="audiences" v={{ excludedAudienceIds: [...exAud] }} />
        <div>
          <h3 className="text-sm font-medium">Where your orders come from (last 30 days)</h3>
          {geo.length === 0 ? <p className="text-sm text-muted">No orders with a delivery state yet.</p> : (
            <div className="mt-1 overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Orders and revenue by state, last 30 days</caption>
                <thead><tr className="border-b border-border text-left text-xs text-muted"><th scope="col" className="py-1 pr-3 font-medium">State</th><th scope="col" className="py-1 pr-3 text-right font-medium">Orders</th><th scope="col" className="py-1 text-right font-medium">Revenue</th></tr></thead>
                <tbody>{geo.map((g) => <tr key={g.state} className="border-b border-border/50"><td className="py-1 pr-3">{g.state}</td><td className="py-1 pr-3 text-right tabular-nums">{g.orders.toLocaleString("en-IN")}</td><td className="py-1 text-right tabular-nums">{formatInr(g.revenue, { compact: true })}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <p className="mt-1 text-xs text-muted">Ad spend and ROAS by state are not stored yet, so they are not shown. Use this to spot states to exclude or focus on.</p>
        </div>
      </Section>

      <Section id="ord" title="Order report settings" intro="Choose sales channels to leave out of revenue and order reports.">
        <div role="alert" className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          <p><strong>This changes your revenue numbers everywhere.</strong> Once reports use this setting, orders from ticked channels disappear from revenue, orders, ROAS and profit across AdPilot. Your store data is not deleted, and you can undo this any time.</p>
        </div>
        {channelKeys.length === 0 ? <p className="text-sm text-muted">No sales channel information on your orders yet. It appears after your next store sync.</p> : (
          <ul className="space-y-1">
            {channelKeys.map((k) => {
              const row = channels.find((c) => c.key === k);
              return (
                <li key={k}>
                  <label className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface2">
                    <input type="checkbox" disabled={!canEdit} checked={exCh.has(k)} onChange={() => toggle(exCh, setExCh, k)} className="h-4 w-4 accent-[hsl(var(--accent))]" />
                    <span>Leave out {channelLabel(k)}</span>
                    <span className="text-xs text-muted">{row ? `${row.orders.toLocaleString("en-IN")} orders · ${formatInr(row.revenue, { compact: true })}` : "no orders found"}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {canEdit && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm">Add another channel by name
              <Input value={other} maxLength={60} onChange={(e) => setOther(e.target.value)} placeholder="e.g. pos" />
            </label>
            <Button variant="secondary" disabled={!other.trim()} onClick={() => { setExCh(new Set([...exCh, other.trim().toLowerCase().replace(/\s+/g, "_")])); setOther(""); }}>Add</Button>
          </div>
        )}
        <SaveBtn s="orders" v={{ excludedSalesChannels: [...exCh] }} />
      </Section>

      <Section id="fun" title="Funnel mapping">{funnel}</Section>
    </div>
  );
}
