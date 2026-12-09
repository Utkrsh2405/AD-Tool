"use client";
import { useId, useState, useTransition } from "react";
import { Lightbulb, Plus, Sparkles, Trash2, X } from "lucide-react";
import type { KeywordIdea, KeywordMatchType, SearchKeyword, SearchKeywordGroup } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { Tabs } from "@/components/ui/tabs";
import { Field, MoneyInput } from "@/components/studio";
import { keywordIdeasAction } from "@/server/google-studio/actions-search";
import { MATCH_HELP, MATCH_LABEL, autoGroupIdeas, formatKeyword, keywordKey, parseKeywordBulk } from "@/server/google-studio/pure";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { cn } from "@/lib/utils";
import { emptyGroup } from "./search-form";
import { RsaEditor } from "./rsa-editor";

const MATCHES: KeywordMatchType[] = ["BROAD", "PHRASE", "EXACT"];
const COMP_TONE = { LOW: "success", MEDIUM: "warning", HIGH: "danger", UNKNOWN: "neutral" } as const;
const COMP_LABEL = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", UNKNOWN: "n/a" } as const;

function IdeasPanel({ groups, onAdd, onGroupsFromIdeas }: {
  groups: SearchKeywordGroup[]; onAdd: (groupIdx: number, kws: SearchKeyword[]) => void;
  onGroupsFromIdeas: (g: { theme: string; ideas: KeywordIdea[] }[]) => void;
}) {
  const [seeds, setSeeds] = useState("");
  const [url, setUrl] = useState("");
  const [ideas, setIdeas] = useState<KeywordIdea[] | null>(null);
  const [sim, setSim] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState(0);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  function fetchIdeas() {
    setErr(null);
    start(async () => {
      const r = await keywordIdeasAction({ seeds: seeds.split(/[\n,]/), url: url.trim() || undefined });
      if (!r.ok) { setErr(r.error); toast.error(r.error); return; }
      setIdeas(r.ideas); setSim(r.simulated); setSel(new Set());
      if (!r.ideas.length) toast.info("No ideas found. Try different words.");
    });
  }
  const chosen = (ideas ?? []).filter((i) => sel.has(i.text));
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface2/50 p-4">
      <div className="flex items-center gap-2"><Lightbulb size={16} aria-hidden className="text-accent" /><h4 className="text-sm font-semibold">Get keyword ideas</h4>{sim && <Badge>sample ideas</Badge>}</div>
      <p className="text-xs text-muted">Type a few products or topics, or paste your website. We show what people search each month and what a click may cost.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="ideas-seeds" className="text-xs text-muted">Products or topics (comma or new line)</label><textarea id="ideas-seeds" rows={2} value={seeds} onChange={(e) => setSeeds(e.target.value)} placeholder="running shoes, trail shoes" className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" /></div>
        <div><label htmlFor="ideas-url" className="text-xs text-muted">Website address (optional)</label><Input id="ideas-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourstore.in" /></div>
      </div>
      <Button onClick={fetchIdeas} disabled={pending}>{pending ? "Finding ideas..." : "Find ideas"}</Button>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      {ideas && ideas.length > 0 && (
        <div className="space-y-3">
          <div className="max-h-72 overflow-auto rounded-lg border border-border bg-card">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Keyword ideas</caption>
              <thead className="sticky top-0 bg-surface2 text-xs text-muted"><tr><th className="w-8 p-2"><span className="sr-only">Select</span></th><th className="p-2">Keyword</th><th className="p-2 text-right">Searches / month</th><th className="p-2">Competition</th><th className="hidden p-2 text-right sm:table-cell">Cost per click</th></tr></thead>
              <tbody>
                {ideas.map((i) => (
                  <tr key={i.text} className="border-t border-border">
                    <td className="p-2"><input type="checkbox" aria-label={`Select ${i.text}`} checked={sel.has(i.text)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(i.text); else n.delete(i.text); setSel(n); }} className="h-4 w-4 accent-[hsl(var(--accent))]" /></td>
                    <td className="p-2 font-medium">{i.text}</td>
                    <td className="p-2 text-right tabular-nums">{i.avgMonthlySearches !== undefined ? formatNumberIndian(i.avgMonthlySearches) : "n/a"}</td>
                    <td className="p-2"><Badge tone={COMP_TONE[i.competition]}>{COMP_LABEL[i.competition]}</Badge></td>
                    <td className="hidden p-2 text-right tabular-nums sm:table-cell">{i.lowBidInr !== undefined ? `${formatInr(i.lowBidInr)} to ${formatInr(i.highBidInr ?? i.lowBidInr)}` : "n/a"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setSel(sel.size === ideas.length ? new Set() : new Set(ideas.map((i) => i.text)))}>{sel.size === ideas.length ? "Clear selection" : "Select all"}</Button>
            <Select aria-label="Add selected ideas to group" value={target} onChange={(e) => setTarget(Number(e.target.value))} className="w-44">
              {groups.map((g, i) => <option key={i} value={i}>{g.name || `Group ${i + 1}`}</option>)}
            </Select>
            <Button disabled={chosen.length === 0} onClick={() => { onAdd(target, chosen.map((c) => ({ text: c.text, matchType: "PHRASE" as const }))); toast.success(`Added ${chosen.length} keyword(s) as phrase match.`); setSel(new Set()); }}>Add {chosen.length || ""} to group</Button>
            <Button variant="secondary" onClick={() => { const g = autoGroupIdeas(chosen.length ? chosen : ideas); onGroupsFromIdeas(g); toast.success(`Created ${g.length} themed group(s).`); setSel(new Set()); }}><Sparkles size={14} aria-hidden /> Auto-group into themes</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function KeywordEditor({ group, onChange }: { group: SearchKeywordGroup; onChange: (g: SearchKeywordGroup) => void }) {
  const [bulk, setBulk] = useState("");
  const bulkId = useId();
  const [defMatch, setDefMatch] = useState<KeywordMatchType>("BROAD");
  const add = () => {
    const { keywords, skipped } = parseKeywordBulk(bulk, defMatch);
    const have = new Set(group.keywords.map(keywordKey));
    const fresh = keywords.filter((k) => !have.has(keywordKey(k)));
    if (!fresh.length) { toast.info(skipped ? "Those keywords are already in this group." : "Type or paste some keywords first."); return; }
    onChange({ ...group, keywords: [...group.keywords, ...fresh] });
    setBulk("");
    toast.success(`Added ${fresh.length} keyword(s)${keywords.length - fresh.length + skipped ? `, skipped ${keywords.length - fresh.length + skipped} duplicate or invalid` : ""}.`);
  };
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={bulkId} className="block text-sm font-medium">Add keywords</label>
        <p className="text-xs text-muted">One per line. Use [brackets] for exact match and &quot;quotes&quot; for phrase match. Plain words use the match type you pick.</p>
        <textarea id={bulkId} rows={4} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'running shoes\n"trail running shoes"\n[buy sports shoes online]'} className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 font-mono text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Select aria-label="Match type for plain keywords" value={defMatch} onChange={(e) => setDefMatch(e.target.value as KeywordMatchType)} className="w-36">{MATCHES.map((m) => <option key={m} value={m}>{MATCH_LABEL[m]} match</option>)}</Select>
          <Button onClick={add}><Plus size={14} aria-hidden /> Add keywords</Button>
        </div>
        <p className="mt-1 text-xs text-muted">{MATCH_HELP[defMatch]}</p>
      </div>
      {group.keywords.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label={`Keywords in ${group.name}`}>
          {group.keywords.map((k, i) => (
            <li key={keywordKey(k)} className="flex items-center gap-2 p-2">
              <span className="min-w-0 flex-1 truncate font-mono text-sm">{formatKeyword(k)}</span>
              <div role="group" aria-label={`Match type for ${k.text}`} className="flex rounded-lg border border-border p-0.5">
                {MATCHES.map((m) => (
                  <button key={m} type="button" aria-pressed={k.matchType === m} title={MATCH_HELP[m]}
                    onClick={() => onChange({ ...group, keywords: group.keywords.map((x, j) => (j === i ? { ...x, matchType: m } : x)) })}
                    className={cn("rounded-md px-2 py-0.5 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", k.matchType === m ? "bg-accent text-accentFg" : "text-muted hover:text-fg")}>{MATCH_LABEL[m]}</button>
                ))}
              </div>
              <Button variant="ghost" aria-label={`Remove keyword ${k.text}`} className="px-2" onClick={() => onChange({ ...group, keywords: group.keywords.filter((_, j) => j !== i) })}><X size={14} aria-hidden /></Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function KeywordGroupsBuilder({ groups, onChange, finalUrl }: { groups: SearchKeywordGroup[]; onChange: (g: SearchKeywordGroup[]) => void; finalUrl: string }) {
  const [active, setActive] = useState(0);
  const [tab, setTab] = useState<"keywords" | "ad">("keywords");
  const idx = Math.min(active, groups.length - 1);
  const g = groups[idx]!;
  const update = (ng: SearchKeywordGroup) => onChange(groups.map((x, i) => (i === idx ? ng : x)));
  const mergeInto = (list: SearchKeywordGroup[], gi: number, kws: SearchKeyword[]) =>
    list.map((x, i) => (i === gi ? { ...x, keywords: [...x.keywords, ...kws.filter((k) => !x.keywords.some((y) => keywordKey(y) === keywordKey(k)))] } : x));
  return (
    <div className="space-y-4">
      <IdeasPanel
        groups={groups}
        onAdd={(gi, kws) => onChange(mergeInto(groups, gi, kws))}
        onGroupsFromIdeas={(themes) => {
          const created = themes.map((t) => ({ ...emptyGroup(t.theme.replace(/\b\w/g, (c) => c.toUpperCase())), theme: t.theme, keywords: t.ideas.map((i) => ({ text: i.text, matchType: "PHRASE" as const })) }));
          const base = groups.length === 1 && groups[0]!.keywords.length === 0 ? [] : groups;
          onChange([...base, ...created].slice(0, 50)); setActive(base.length);
        }}
      />
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Keyword groups">
        {groups.map((x, i) => (
          <button key={i} role="tab" aria-selected={i === idx} type="button" onClick={() => setActive(i)}
            className={cn("rounded-lg border px-3 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", i === idx ? "border-accent bg-accent/10 font-medium" : "border-border text-muted hover:text-fg")}>
            {x.name || `Group ${i + 1}`} <span className="text-xs text-muted">({x.keywords.length})</span>
          </button>
        ))}
        <Button variant="secondary" disabled={groups.length >= 50} onClick={() => { onChange([...groups, emptyGroup(`Group ${groups.length + 1}`)]); setActive(groups.length); }}><Plus size={14} aria-hidden /> New group</Button>
      </div>
      <p className="text-xs text-muted">A group is one theme (like &quot;running shoes&quot;) with its own keywords and its own ad. Keep each group to one idea.</p>

      <div className="space-y-4 rounded-xl border border-border p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Group name" htmlFor="grp-name"><Input id="grp-name" value={g.name} onChange={(e) => update({ ...g, name: e.target.value })} maxLength={100} /></Field>
          <Field label="Cost per click limit" htmlFor="grp-cpc" optional hint="Most you will pay for one click. Used with manual bidding."><MoneyInput id="grp-cpc" label="Group max cost per click" value={g.maxCpcInr ?? null} onChange={(v) => update({ ...g, maxCpcInr: v ?? undefined })} /></Field>
          <Field label="Page people land on" htmlFor="grp-url" optional hint="Leave empty to use the campaign page."><Input id="grp-url" type="url" value={g.rsa.finalUrl ?? ""} onChange={(e) => update({ ...g, rsa: { ...g.rsa, finalUrl: e.target.value } })} placeholder="https://" /></Field>
        </div>
        <Tabs label="Group sections" value={tab} onChange={(v) => setTab(v as "keywords" | "ad")} items={[{ id: "keywords", label: `Keywords (${g.keywords.length})` }, { id: "ad", label: "Ad text" }]} />
        {tab === "keywords" ? <KeywordEditor key={idx} group={g} onChange={update} /> : <RsaEditor rsa={g.rsa} onChange={(rsa) => update({ ...g, rsa })} keywords={g.keywords} finalUrl={g.rsa.finalUrl || finalUrl} />}
        {groups.length > 1 && (
          <div className="border-t border-border pt-3"><Button variant="danger" onClick={() => { onChange(groups.filter((_, i) => i !== idx)); setActive(0); toast.info(`Removed "${g.name}".`); }}><Trash2 size={14} aria-hidden /> Remove this group</Button></div>
        )}
      </div>
    </div>
  );
}
