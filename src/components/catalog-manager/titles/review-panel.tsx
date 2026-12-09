"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { SampleBadge } from "@/components/demo/demo-badge";
import { diffWords } from "@/lib/catalog-manager/titles/constraints";
import { applyApprovedTitlesAction, decideTitlesAction } from "@/server/catalog-manager/titles/actions";
import type { ReviewRow } from "@/server/catalog-manager/titles/review-data";

/** Word diff that does not rely on colour: removed words are struck through and marked, added words are underlined and marked. */
export function TitleDiff({ original, suggested }: { original: string; suggested: string }) {
  const parts = useMemo(() => diffWords(original, suggested), [original, suggested]);
  return (
    <p className="text-sm leading-relaxed">
      {parts.map((p, i) =>
        p.kind === "same" ? <span key={i}>{p.text} </span>
        : p.kind === "removed" ? <del key={i} className="text-danger line-through"><span className="sr-only">Removed: </span>{p.text} </del>
        : <ins key={i} className="font-medium text-success underline decoration-2"><span className="sr-only">Added: </span>{p.text} </ins>,
      )}
    </p>
  );
}

const TABS = [
  { key: "PENDING", label: "To review" },
  { key: "APPROVED", label: "Approved" },
  { key: "PUBLISHED", label: "Applied" },
  { key: "REJECTED", label: "Rejected or blocked" },
] as const;

export function ReviewPanel({ rows, counts, canEdit }: { rows: ReviewRow[]; counts: Record<string, number>; canEdit: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("PENDING");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<null | "approve" | "apply">(null);
  const [busy, start] = useTransition();
  const shown = rows.filter((r) => r.status === tab);
  const selected = shown.filter((r) => sel.has(r.id));
  const approved = rows.filter((r) => r.status === "APPROVED");

  function decide(ids: string[], decision: "APPROVED" | "REJECTED") {
    start(async () => {
      const r = await decideTitlesAction({ ids, decision });
      if (!r.ok) return void toast.error(r.error);
      toast.success(decision === "APPROVED" ? `Approved ${r.changed}.${r.blocked ? ` ${r.blocked} blocked by the checks.` : ""} Not applied yet.` : `Rejected ${r.changed}.`);
      setSel(new Set());
      setPreview(null);
      router.refresh();
    });
  }
  function apply() {
    start(async () => {
      const r = await applyApprovedTitlesAction();
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${r.applied} titles saved. They go out with your next catalog push; Shopify is not changed.`);
      setPreview(null);
      router.refresh();
    });
  }
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <section aria-labelledby="review-h" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="review-h" className="text-base font-semibold">Review suggestions</h2>
        <Button onClick={() => setPreview("apply")} disabled={!canEdit || approved.length === 0}>Apply approved ({approved.length})</Button>
      </div>
      <div role="tablist" aria-label="Suggestion status" className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t.key} role="tab" id={`rv-tab-${t.key}`} aria-controls="rv-panel" aria-selected={tab === t.key} onClick={() => { setTab(t.key); setSel(new Set()); }}
            className={`rounded-lg px-3 py-1.5 text-sm ${tab === t.key ? "bg-accent text-accentFg" : "text-muted hover:bg-surface2"}`}>
            {t.label} ({counts[t.key] ?? 0})
          </button>
        ))}
      </div>
      {tab === "PENDING" && shown.length > 0 && canEdit && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={selected.length === shown.length} onChange={(e) => setSel(e.target.checked ? new Set(shown.map((r) => r.id)) : new Set())} /> Select all</label>
          <Button variant="secondary" disabled={!selected.length || busy} onClick={() => setPreview("approve")}>Approve selected ({selected.length})</Button>
          <Button variant="ghost" disabled={!selected.length || busy} onClick={() => decide(selected.map((r) => r.id), "REJECTED")}>Reject selected</Button>
        </div>
      )}
      <div id="rv-panel" role="tabpanel" aria-labelledby={`rv-tab-${tab}`}>
      {shown.length === 0 ? (
        <EmptyState title={tab === "PENDING" ? "Nothing to review" : "Nothing here yet"} description={tab === "PENDING" ? "Press Generate new AI asset to get suggestions. Each one needs your approval before it can be used." : undefined} />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {shown.slice(0, 100).map((r) => (
            <li key={r.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
              {tab === "PENDING" && canEdit && <input type="checkbox" className="mt-1" aria-label={`Select suggestion for ${r.original}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} />}
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-xs text-muted">Before: {r.original} ({r.original.length} characters)</p>
                <TitleDiff original={r.original} suggested={r.suggested} />
                <p className="text-xs text-muted">After: {r.suggested.length} characters {r.isSample && <SampleBadge className="ml-1" />}</p>
                {tab === "REJECTED" && (
                  <p className="text-xs text-danger">{r.problems.length ? r.problems.join(" ") : "Rejected."}</p>
                )}
              </div>
              {tab === "PENDING" && canEdit && (
                <div className="flex shrink-0 gap-2">
                  <Button variant="secondary" disabled={busy} onClick={() => decide([r.id], "APPROVED")} aria-label={`Approve title for ${r.original}`}><Check size={16} aria-hidden /> Approve</Button>
                  <Button variant="ghost" disabled={busy} onClick={() => decide([r.id], "REJECTED")} aria-label={`Reject title for ${r.original}`}><X size={16} aria-hidden /> Reject</Button>
                </div>
              )}
              {tab === "APPROVED" && <Badge tone="success">Approved, not applied</Badge>}
            </li>
          ))}
        </ul>
      )}
      </div>
      {shown.length > 100 && <p className="text-xs text-muted">Showing the first 100 of {shown.length}.</p>}

      <Dialog open={preview === "approve"} onClose={() => setPreview(null)} title={`Approve ${selected.length} titles?`} description="Approving does not change your ads. You still have to press Apply approved.">
        <PreviewList rows={selected} />
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPreview(null)}>Cancel</Button>
          <Button disabled={busy} onClick={() => decide(selected.map((r) => r.id), "APPROVED")}>Approve</Button>
        </div>
      </Dialog>
      <Dialog open={preview === "apply"} onClose={() => setPreview(null)} title={`Apply ${approved.length} approved titles?`} description="These titles will be used the next time your catalog is pushed to Google or Meta. Your Shopify store is not changed.">
        <PreviewList rows={approved} />
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setPreview(null)}>Cancel</Button>
          <Button disabled={busy} onClick={apply}>Apply</Button>
        </div>
      </Dialog>
    </section>
  );
}

function PreviewList({ rows }: { rows: ReviewRow[] }) {
  return (
    <ul className="max-h-64 space-y-2 overflow-y-auto text-sm">
      {rows.slice(0, 20).map((r) => <li key={r.id} className="rounded-lg border border-border p-2"><TitleDiff original={r.original} suggested={r.suggested} /></li>)}
      {rows.length > 20 && <li className="text-xs text-muted">and {rows.length - 20} more</li>}
    </ul>
  );
}
