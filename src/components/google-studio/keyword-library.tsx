"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Plus, Trash2, Upload } from "lucide-react";
import type { KeywordMatchType } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { Field, PreviewConfirm, SimulatedBadge } from "@/components/studio";
import { csvToTable } from "@/lib/studio/csv";
import { deleteKeywordListAction, listKeywordListsAction, pushNegativeListAction, saveKeywordListAction, seedSampleListsAction } from "@/server/google-studio/actions-lists";
import type { KeywordListView, StudioState } from "@/server/google-studio/types";
import { dedupeKeywords, findNegativeConflicts, formatKeyword, parseKeywordBulk, toCsv } from "@/server/google-studio/pure";
import { cn } from "@/lib/utils";

type Draft = { id?: string; name: string; kind: "GROUPS" | "NEGATIVES"; items: { text: string; matchType: KeywordMatchType }[] };
const blank = (kind: Draft["kind"]): Draft => ({ name: "", kind, items: [] });

export function KeywordLibrary({ state }: { state: StudioState }) {
  const [lists, setLists] = useState<KeywordListView[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<KeywordListView | null>(null);
  const [push, setPush] = useState<KeywordListView | null>(null);

  const load = useCallback(async () => { try { setLists(await listKeywordListsAction()); } catch { setLists([]); toast.error("Could not load your lists."); } }, []);
  useEffect(() => { void load(); }, [load]);

  const allNeg = useMemo(() => (lists ?? []).filter((l) => l.kind === "NEGATIVES").flatMap((l) => l.items.map((i) => ({ ...i, list: l.name }))), [lists]);
  const conflictsFor = (l: { items: Draft["items"]; kind: string }) => (l.kind === "GROUPS" ? findNegativeConflicts(l.items, allNeg) : []);

  async function save() {
    if (!draft) return;
    setBusy(true);
    const r = await saveKeywordListAction(draft);
    setBusy(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success(r.removedDuplicates ? `Saved. Removed ${r.removedDuplicates} duplicate(s).` : "List saved.");
    setDraft(null); void load();
  }
  function addText() {
    if (!draft) return;
    const { keywords, skipped } = parseKeywordBulk(text, "BROAD");
    const merged = dedupeKeywords([...draft.items, ...keywords.map((k) => ({ text: k.text, matchType: k.matchType }))]);
    setDraft({ ...draft, items: merged.kept }); setText("");
    toast.success(`Added ${keywords.length} keyword(s)${skipped || merged.removed ? `, skipped ${skipped + merged.removed}` : ""}.`);
  }
  async function importCsv(file: File | undefined) {
    if (!file || !draft) return;
    if (file.size > 5_000_000) { toast.error("That file is too big (limit 5 MB)."); return; }
    const t = csvToTable(await file.text());
    const col = t.headers.find((h) => /keyword|term|text/i.test(h)) ?? t.headers[0];
    const mcol = t.headers.find((h) => /match/i.test(h));
    if (!col) { toast.error("The file looks empty."); return; }
    const lines = t.rows.map((r) => { const raw = (r[col] ?? "").trim(); const m = (mcol ? r[mcol] ?? "" : "").toUpperCase(); return m === "EXACT" ? `[${raw}]` : m === "PHRASE" ? `"${raw}"` : raw; });
    const { keywords } = parseKeywordBulk(lines.join("\n"), "BROAD");
    const merged = dedupeKeywords([...draft.items, ...keywords]);
    setDraft({ ...draft, items: merged.kept });
    { const added = merged.kept.length - draft.items.length; toast.success(`Imported ${added} keyword(s)${keywords.length > added ? `, skipped ${keywords.length - added} already in the list` : ""}.`); }
  }
  function exportCsv(l: { name: string; items: Draft["items"] }) {
    const url = URL.createObjectURL(new Blob([toCsv(l.items)], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `${l.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "keywords"}.csv`; a.click(); URL.revokeObjectURL(url);
  }

  if (lists === null) return <div aria-busy="true" aria-label="Loading lists" className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>;

  if (draft) {
    const conflicts = conflictsFor(draft);
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <h2 className="text-lg font-semibold">{draft.id ? "Edit list" : draft.kind === "NEGATIVES" ? "New negative list" : "New keyword list"}</h2>
        <Field label="List name" htmlFor="l-name"><Input id="l-name" value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
        <div>
          <label htmlFor="l-text" className="block text-sm font-medium">Add keywords</label>
          <p className="text-xs text-muted">One per line. [exact], &quot;phrase&quot; or plain (broad).</p>
          <textarea id="l-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 font-mono text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" />
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={addText}><Plus size={14} aria-hidden /> Add</Button>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium shadow-sm hover:bg-surface2 focus-within:outline focus-within:outline-2 focus-within:outline-ring"><Upload size={14} aria-hidden /> Import CSV<input type="file" accept=".csv,.txt" className="sr-only" aria-label="Import keywords from CSV" onChange={(e) => { void importCsv(e.target.files?.[0]); e.target.value = ""; }} /></label>
            <Button variant="secondary" disabled={!draft.items.length} onClick={() => { const r = dedupeKeywords(draft.items); setDraft({ ...draft, items: r.kept }); toast.info(r.removed ? `Removed ${r.removed} duplicate(s).` : "No duplicates found."); }}>Remove duplicates</Button>
            <Button variant="secondary" disabled={!draft.items.length} onClick={() => exportCsv(draft)}><Download size={14} aria-hidden /> Export CSV</Button>
          </div>
        </div>
        {conflicts.length > 0 && (
          <div role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"><p className="font-medium">{conflicts.length} keyword(s) are blocked by a negative word:</p><ul className="mt-1 list-disc pl-4">{conflicts.slice(0, 8).map((c, i) => <li key={i}>{c.positive} is blocked by {c.negative}</li>)}</ul></div>
        )}
        <p className="text-sm text-muted">{draft.items.length} keyword(s)</p>
        {draft.items.length > 0 && (
          <ul className="max-h-80 divide-y divide-border overflow-auto rounded-lg border border-border">
            {draft.items.map((k, i) => (
              <li key={i} className="flex items-center gap-2 p-2"><span className="flex-1 truncate font-mono text-sm">{formatKeyword(k)}</span>
                <Select aria-label={`Match type for ${k.text}`} value={k.matchType} onChange={(e) => setDraft({ ...draft, items: draft.items.map((x, j) => (j === i ? { ...x, matchType: e.target.value as KeywordMatchType } : x)) })} className="w-28"><option value="BROAD">Broad</option><option value="PHRASE">Phrase</option><option value="EXACT">Exact</option></Select>
                <Button variant="ghost" aria-label={`Remove ${k.text}`} className="px-2" onClick={() => setDraft({ ...draft, items: draft.items.filter((_, j) => j !== i) })}><Trash2 size={14} aria-hidden /></Button></li>
            ))}
          </ul>
        )}
        <div className="flex gap-2"><Button onClick={save} disabled={busy || !draft.name.trim() || !state.canWrite}>{busy ? "Saving..." : "Save list"}</Button><Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button></div>
      </div>
    );
  }

  const groups = lists.filter((l) => l.kind === "GROUPS");
  const negs = lists.filter((l) => l.kind === "NEGATIVES");
  const card = (l: KeywordListView) => {
    const c = conflictsFor(l).length;
    return (
      <li key={l.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-3">
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{l.name} {l.simulated && <SimulatedBadge />}</p><p className="text-xs text-muted">{l.items.length} keywords {l.externalId && "· sent to Google"} {c > 0 && <Badge tone="warning">{c} blocked</Badge>}</p></div>
        <Button variant="secondary" onClick={() => setDraft({ id: l.id, name: l.name, kind: l.kind, items: l.items })}>Edit</Button>
        <Button variant="ghost" aria-label={`Export ${l.name}`} onClick={() => exportCsv(l)} className="px-2"><Download size={14} aria-hidden /></Button>
        {l.kind === "NEGATIVES" && state.canWrite && <Button variant="secondary" onClick={() => setPush(l)}>{l.externalId ? "Send again" : "Send to Google"}</Button>}
        {state.canWrite && <Button variant="ghost" aria-label={`Delete ${l.name}`} className="px-2" onClick={() => setDel(l)}><Trash2 size={14} aria-hidden /></Button>}
      </li>
    );
  };
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setDraft(blank("GROUPS"))} disabled={!state.canWrite}><Plus size={14} aria-hidden /> New keyword list</Button>
        <Button variant="secondary" onClick={() => setDraft(blank("NEGATIVES"))} disabled={!state.canWrite}><Plus size={14} aria-hidden /> New negative list</Button>
      </div>
      {lists.length === 0 && (
        <EmptyState title="No lists yet" description="Save keywords you use often, and words that should never trigger your ads. Reuse them in every campaign." actions={state.demo ? <Button onClick={async () => { const r = await seedSampleListsAction(); if (r.ok) { toast.success("Sample lists added."); void load(); } else toast.error(r.error); }}>Add sample lists</Button> : undefined} />
      )}
      {groups.length > 0 && <section aria-label="Keyword lists"><h2 className="mb-2 text-sm font-semibold">Keyword lists</h2><ul className="space-y-2">{groups.map(card)}</ul></section>}
      {negs.length > 0 && <section aria-label="Negative lists"><h2 className="mb-2 text-sm font-semibold">Negative lists</h2><p className="mb-2 text-xs text-muted">Words that stop your ads showing. &quot;Send to Google&quot; saves the list in your Google Ads account so campaigns can share it.</p><ul className={cn("space-y-2")}>{negs.map(card)}</ul></section>}

      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title="Delete this list?" description={`"${del?.name}" will be removed from AdPilot. A copy already sent to Google stays there.`} confirmLabel="Delete" danger onConfirm={async () => { const r = await deleteKeywordListAction(del!.id); setDel(null); if (r.ok) { toast.success("List deleted."); void load(); } else toast.error(r.error); }} />
      <PreviewConfirm open={!!push} onClose={() => setPush(null)} busy={busy} simulated={state.demo} safeLabel="Send to Google" title="Send negative list to Google"
        summary={[`Creates a shared negative list "${push?.name}" with ${push?.items.length ?? 0} words in your Google Ads account.`, "It does not change any campaign by itself, and it cannot spend money."]}
        onConfirm={async () => { setBusy(true); const r = await pushNegativeListAction(push!.id); setBusy(false); if (r.ok) { toast.success(r.simulated ? "Saved (simulated)." : "Sent to Google."); setPush(null); void load(); } else toast.error(r.error); }} />
    </div>
  );
}
