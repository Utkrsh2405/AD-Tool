"use client";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { Field } from "@/components/studio";
import { RuleBuilder } from "@/components/catalog/rule-builder";
import { defaultRule } from "@/components/catalog/rule-row";
import { PreviewPanel } from "@/components/catalog/preview-panel";
import type { Suggestions } from "@/components/catalog/types";
import { describeTree, validateTree, type RuleTree } from "@/lib/productsets";
import { createSet, pushNow, updateSet } from "@/server/productsets/actions";
import type { CatalogView } from "@/server/meta-studio/types";

export interface SetRow { id: string; name: string; memberCount: number }

/** Build or edit a rule-based product set and send it to a Meta catalog. Reuses the shared rule builder. */
export function ProductSetPanel({ catalogs, sets, suggestions, canEdit, onDone }: { catalogs: CatalogView[]; sets: SetRow[]; suggestions: Suggestions; canEdit: boolean; onDone: () => void }) {
  const [name, setName] = useState("");
  const [tree, setTree] = useState<RuleTree>({ op: "AND", rules: [defaultRule()] });
  const [catalog, setCatalog] = useState(catalogs.find((c) => c.isPrimary)?.id ?? catalogs[0]?.id ?? "");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = validateTree(tree);

  async function save(push: boolean) {
    setBusy(true); setError(null);
    const payload = { name: name.trim(), ruleTree: tree, targets: catalog ? [{ catalogId: catalog }] : [], autoRefresh: true };
    const r = editing ? await updateSet(editing, payload) : await createSet(payload);
    if (!r.ok) { setBusy(false); setError(r.error); toast.error(r.error); return; }
    const id = editing ?? ("id" in r && typeof r.id === "string" ? r.id : "");
    if (!editing && id) setEditing(id);
    if (push && id) {
      const p = await pushNow(id);
      setBusy(false);
      if (!p.ok) { setError(p.error); toast.error(p.error); return; }
      toast.success("Set saved and sent to Meta.");
    } else { setBusy(false); toast.success("Set saved."); }
    onDone();
  }

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div><h3 className="text-base font-semibold">Product sets</h3><p className="text-sm text-muted">A product set is a group of products picked by rules, like &quot;in stock and under Rs 2,000&quot;. Use sets in catalog ads. It updates by itself as stock changes.</p></div>
      {sets.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Existing sets">
          {sets.map((s) => <Badge key={s.id} tone="neutral">{s.name} · {s.memberCount}</Badge>)}
        </div>
      )}
      {!canEdit ? <p className="text-sm text-muted">Building sets needs the Marketer role or higher.</p> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Set name" htmlFor="ps-name"><Input id="ps-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Bestsellers in stock" /></Field>
            <Field label="Send to catalog" htmlFor="ps-cat">
              <select id="ps-cat" value={catalog} onChange={(e) => setCatalog(e.target.value)} className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                {catalogs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </div>
          <RuleBuilder value={tree} onChange={setTree} suggestions={suggestions} />
          <p className="text-xs text-muted">{valid.ok ? `In plain words: ${describeTree(tree)}` : valid.error}</p>
          <PreviewPanel tree={tree} />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" disabled={busy || !name.trim() || !valid.ok} onClick={() => save(false)}>{editing ? "Save changes" : "Save set"}</Button>
            <Button disabled={busy || !name.trim() || !valid.ok || !catalog} onClick={() => save(true)}>{busy ? "Working..." : "Save and send to Meta"}</Button>
          </div>
        </>
      )}
    </Card>
  );
}
