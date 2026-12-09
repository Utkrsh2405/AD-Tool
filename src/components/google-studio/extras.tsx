"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { GoogleUserListItem, NegativeKeyword, SearchAssets } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { Field, MoneyInput, TagInput } from "@/components/studio";
import type { KeywordListView } from "@/server/google-studio/types";
import { findNegativeConflicts, formatKeyword, parseKeywordBulk } from "@/server/google-studio/pure";
import type { Form } from "./search-form";

export function NegativesSection({ f, set, lists }: { f: Form; set: (p: Partial<Form>) => void; lists: KeywordListView[] }) {
  const [text, setText] = useState("");
  const negLists = lists.filter((l) => l.kind === "NEGATIVES");
  const positives = f.groups.flatMap((g) => g.keywords);
  const sharedNeg: NegativeKeyword[] = negLists.filter((l) => f.sharedListIds.includes(l.id)).flatMap((l) => l.items);
  const conflicts = findNegativeConflicts(positives, [...f.negatives, ...sharedNeg]);
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="neg-bulk" className="block text-sm font-medium">Words to block (whole campaign)</label>
        <p className="text-xs text-muted">Negative keywords stop your ad showing for searches with these words, like &quot;free&quot; or &quot;jobs&quot;. One per line; same [exact] and &quot;phrase&quot; style.</p>
        <textarea id="neg-bulk" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={"free\n\"second hand\"\n[repair]"} className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 font-mono text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" />
        <Button variant="secondary" className="mt-2" onClick={() => {
          const { keywords } = parseKeywordBulk(text, "BROAD");
          const have = new Set(f.negatives.map((n) => `${n.matchType}:${n.text}`));
          const fresh = keywords.filter((k) => !have.has(`${k.matchType}:${k.text}`));
          if (!fresh.length) { toast.info("Nothing new to add."); return; }
          set({ negatives: [...f.negatives, ...fresh.map((k) => ({ text: k.text, matchType: k.matchType }))] }); setText(""); toast.success(`Blocked ${fresh.length} word(s).`);
        }}><Plus size={14} aria-hidden /> Add</Button>
      </div>
      {f.negatives.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Campaign negative keywords">
          {f.negatives.map((n, i) => <li key={i} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface2 px-2 py-0.5 font-mono text-xs">{formatKeyword(n)}<button type="button" aria-label={`Remove negative ${formatKeyword(n)}`} onClick={() => set({ negatives: f.negatives.filter((_, j) => j !== i) })}><X size={12} aria-hidden /></button></li>)}
        </ul>
      )}
      <div>
        <p className="text-sm font-medium">Saved lists</p>
        {negLists.length === 0 ? <p className="text-xs text-muted">No saved negative lists yet. Create one in Keywords & negatives.</p> : (
          <ul className="mt-1 space-y-1">
            {negLists.map((l) => (
              <li key={l.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={f.sharedListIds.includes(l.id)} onChange={(e) => set({ sharedListIds: e.target.checked ? [...f.sharedListIds, l.id] : f.sharedListIds.filter((x) => x !== l.id) })} />{l.name} <span className="text-xs text-muted">({l.items.length} words)</span></label></li>
            ))}
          </ul>
        )}
      </div>
      {conflicts.length > 0 && (
        <div role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
          <p className="font-medium">A blocked word would stop some of your own keywords from showing:</p>
          <ul className="mt-1 list-disc pl-4">{conflicts.slice(0, 6).map((c, i) => <li key={i}>{c.positive} is blocked by {c.negative}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

type A = SearchAssets;
export function ExtensionsSection({ f, set }: { f: Form; set: (p: Partial<Form>) => void }) {
  const a = f.assets;
  const up = (p: Partial<A>) => set({ assets: { ...a, ...p } });
  const links = a.sitelinks ?? [];
  const snippets = a.structuredSnippets ?? [];
  const prices = a.prices ?? [];
  const promos = a.promotions ?? [];
  return (
    <div className="space-y-6">
      <p className="text-xs text-muted">Extensions add extra links and facts under your ad. They make it bigger and usually get more clicks.</p>
      <div>
        <h4 className="text-sm font-medium">Sitelinks <span className="font-normal text-muted">(extra links, aim for 4)</span></h4>
        {links.map((s, i) => (
          <div key={i} className="mt-2 grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
            <div><label className="text-xs text-muted" htmlFor={`sl-t-${i}`}>Link text ({s.text.length}/25)</label><Input id={`sl-t-${i}`} maxLength={25} value={s.text} onChange={(e) => up({ sitelinks: links.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} /></div>
            <div><label className="text-xs text-muted" htmlFor={`sl-u-${i}`}>Page address</label><Input id={`sl-u-${i}`} type="url" value={s.finalUrl} onChange={(e) => up({ sitelinks: links.map((x, j) => (j === i ? { ...x, finalUrl: e.target.value } : x)) })} /></div>
            <div><label className="text-xs text-muted" htmlFor={`sl-d1-${i}`}>Line 1 ({(s.description1 ?? "").length}/35)</label><Input id={`sl-d1-${i}`} maxLength={35} value={s.description1 ?? ""} onChange={(e) => up({ sitelinks: links.map((x, j) => (j === i ? { ...x, description1: e.target.value } : x)) })} /></div>
            <div className="flex items-end gap-2"><div className="flex-1"><label className="text-xs text-muted" htmlFor={`sl-d2-${i}`}>Line 2 ({(s.description2 ?? "").length}/35)</label><Input id={`sl-d2-${i}`} maxLength={35} value={s.description2 ?? ""} onChange={(e) => up({ sitelinks: links.map((x, j) => (j === i ? { ...x, description2: e.target.value } : x)) })} /></div><Button variant="ghost" aria-label={`Remove sitelink ${i + 1}`} className="px-2" onClick={() => up({ sitelinks: links.filter((_, j) => j !== i) })}><X size={14} aria-hidden /></Button></div>
          </div>
        ))}
        <Button variant="secondary" className="mt-2" disabled={links.length >= 6} onClick={() => up({ sitelinks: [...links, { text: "", finalUrl: f.finalUrl }] })}><Plus size={14} aria-hidden /> Add sitelink</Button>
        {links.length === 1 && <p className="mt-1 text-xs text-warning">Google needs at least 2 sitelinks to show them.</p>}
      </div>
      <TagInput showLabel label="Callouts (short selling points, up to 25 characters each)" value={a.callouts ?? []} onChange={(v) => up({ callouts: v })} maxLength={25} max={10} placeholder="Free delivery, Cash on delivery..." />
      <div>
        <h4 className="text-sm font-medium">Structured snippets <span className="font-normal text-muted">(a list under a heading, like Brands)</span></h4>
        {snippets.map((s, i) => (
          <div key={i} className="mt-2 space-y-2 rounded-lg border border-border p-3">
            <div className="flex gap-2"><Select aria-label={`Snippet heading ${i + 1}`} value={s.header} onChange={(e) => up({ structuredSnippets: snippets.map((x, j) => (j === i ? { ...x, header: e.target.value } : x)) })}>{["Brands", "Styles", "Types", "Models", "Services", "Destinations"].map((h) => <option key={h}>{h}</option>)}</Select><Button variant="ghost" aria-label={`Remove snippet ${i + 1}`} className="px-2" onClick={() => up({ structuredSnippets: snippets.filter((_, j) => j !== i) })}><X size={14} aria-hidden /></Button></div>
            <TagInput showLabel label={`Snippet ${i + 1} values (at least 3)`} value={s.values} onChange={(v) => up({ structuredSnippets: snippets.map((x, j) => (j === i ? { ...x, values: v } : x)) })} maxLength={25} max={10} />
          </div>
        ))}
        <Button variant="secondary" className="mt-2" disabled={snippets.length >= 3} onClick={() => up({ structuredSnippets: [...snippets, { header: "Types", values: [] }] })}><Plus size={14} aria-hidden /> Add snippet</Button>
      </div>
      <Field label="Call button (Indian mobile or landline)" htmlFor="call-num" optional hint="Lets people ring you straight from the ad.">
        <Input id="call-num" inputMode="tel" value={a.call?.phoneNumber ?? ""} placeholder="98450 12345" onChange={(e) => up({ call: e.target.value ? { countryCode: "IN", phoneNumber: e.target.value } : undefined })} />
      </Field>
      <div>
        <h4 className="text-sm font-medium">Prices <span className="font-normal text-muted">(show product prices in your ad)</span></h4>
        {prices.map((p, i) => (
          <div key={i} className="mt-2 grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-4">
            <div><label className="text-xs text-muted" htmlFor={`pr-h-${i}`}>Name</label><Input id={`pr-h-${i}`} maxLength={25} value={p.header} onChange={(e) => up({ prices: prices.map((x, j) => (j === i ? { ...x, header: e.target.value } : x)) })} /></div>
            <div><label className="text-xs text-muted" htmlFor={`pr-d-${i}`}>Short line</label><Input id={`pr-d-${i}`} maxLength={25} value={p.description} onChange={(e) => up({ prices: prices.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} /></div>
            <div><span className="text-xs text-muted">Price</span><MoneyInput label={`Price ${i + 1}`} value={p.priceInr || null} onChange={(v) => up({ prices: prices.map((x, j) => (j === i ? { ...x, priceInr: v ?? 0 } : x)) })} /></div>
            <div className="flex items-end gap-2"><div className="flex-1"><label className="text-xs text-muted" htmlFor={`pr-u-${i}`}>Page</label><Input id={`pr-u-${i}`} type="url" value={p.finalUrl} onChange={(e) => up({ prices: prices.map((x, j) => (j === i ? { ...x, finalUrl: e.target.value } : x)) })} /></div><Button variant="ghost" aria-label={`Remove price ${i + 1}`} className="px-2" onClick={() => up({ prices: prices.filter((_, j) => j !== i) })}><X size={14} aria-hidden /></Button></div>
          </div>
        ))}
        <Button variant="secondary" className="mt-2" disabled={prices.length >= 8} onClick={() => up({ prices: [...prices, { header: "", description: "", priceInr: 0, finalUrl: f.finalUrl }] })}><Plus size={14} aria-hidden /> Add price</Button>
        {prices.length === 1 && <p className="mt-1 text-xs text-warning">Google needs at least 3 price items to show them.</p>}
      </div>
      <div>
        <h4 className="text-sm font-medium">Promotions <span className="font-normal text-muted">(a sale or discount code)</span></h4>
        {promos.map((p, i) => (
          <div key={i} className="mt-2 grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-4">
            <div><label className="text-xs text-muted" htmlFor={`pm-t-${i}`}>What is on offer</label><Input id={`pm-t-${i}`} maxLength={20} value={p.promotionTarget} onChange={(e) => up({ promotions: promos.map((x, j) => (j === i ? { ...x, promotionTarget: e.target.value } : x)) })} /></div>
            <div><label className="text-xs text-muted" htmlFor={`pm-d-${i}`}>Discount %</label><Input id={`pm-d-${i}`} type="number" min={1} max={100} value={p.discountPercent ?? ""} onChange={(e) => up({ promotions: promos.map((x, j) => (j === i ? { ...x, discountPercent: e.target.value ? Number(e.target.value) : undefined } : x)) })} /></div>
            <div><label className="text-xs text-muted" htmlFor={`pm-c-${i}`}>Code (optional)</label><Input id={`pm-c-${i}`} maxLength={15} value={p.promoCode ?? ""} onChange={(e) => up({ promotions: promos.map((x, j) => (j === i ? { ...x, promoCode: e.target.value || undefined } : x)) })} /></div>
            <div className="flex items-end gap-2"><div className="flex-1"><label className="text-xs text-muted" htmlFor={`pm-u-${i}`}>Page</label><Input id={`pm-u-${i}`} type="url" value={p.finalUrl} onChange={(e) => up({ promotions: promos.map((x, j) => (j === i ? { ...x, finalUrl: e.target.value } : x)) })} /></div><Button variant="ghost" aria-label={`Remove promotion ${i + 1}`} className="px-2" onClick={() => up({ promotions: promos.filter((_, j) => j !== i) })}><X size={14} aria-hidden /></Button></div>
          </div>
        ))}
        <Button variant="secondary" className="mt-2" disabled={promos.length >= 3} onClick={() => up({ promotions: [...promos, { promotionTarget: "", discountPercent: 10, finalUrl: f.finalUrl }] })}><Plus size={14} aria-hidden /> Add promotion</Button>
      </div>
    </div>
  );
}

export function AudiencesSection({ f, set, remote }: { f: Form; set: (p: Partial<Form>) => void; remote: GoogleUserListItem[] }) {
  const usable = remote.filter((r) => r.ready);
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Observation: just watch how these people perform, ads still show to everyone. Targeting: show ads only to these people.</p>
      {usable.length === 0 ? <p className="text-sm text-muted">No ready audiences yet. Build one in Audiences. Lists need about 1,000 people before Google lets you use them.</p> : (
        <ul className="space-y-2">
          {usable.map((u) => {
            const cur = f.audiences.find((a) => a.userListId === u.userListId);
            return (
              <li key={u.userListId} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={!!cur} onChange={(e) => set({ audiences: e.target.checked ? [...f.audiences, { userListId: u.userListId, mode: "OBSERVATION" }] : f.audiences.filter((a) => a.userListId !== u.userListId) })} /><span className="truncate">{u.name}</span></label>
                {cur && <Select aria-label={`How to use ${u.name}`} value={cur.mode} onChange={(e) => set({ audiences: f.audiences.map((a) => (a.userListId === u.userListId ? { ...a, mode: e.target.value as "OBSERVATION" | "TARGETING" } : a)) })} className="w-40"><option value="OBSERVATION">Observation</option><option value="TARGETING">Targeting</option></Select>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function TrackingSection({ f, set }: { f: Form; set: (p: Partial<Form>) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Tracking tags added to your link" htmlFor="suffix" optional hint="Helps your analytics show these clicks came from Google ads. The default works for most stores. Write it without a ? at the start.">
        <Input id="suffix" value={f.finalUrlSuffix} onChange={(e) => set({ finalUrlSuffix: e.target.value })} />
      </Field>
      <Field label="Tracking template" htmlFor="tmpl" optional hint="Only needed if you use a click-tracking tool. It must contain {lpurl}.">
        <Input id="tmpl" value={f.trackingTemplate} onChange={(e) => set({ trackingTemplate: e.target.value })} placeholder="https://track.example.com/?u={lpurl}" />
      </Field>
      {f.trackingTemplate && !f.trackingTemplate.includes("{lpurl}") && <p role="alert" className="text-xs text-danger">The tracking template needs {"{lpurl}"} so people still reach your page.</p>}
    </div>
  );
}
