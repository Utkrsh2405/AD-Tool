"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronDown, Clock, Image as ImageIcon, Package, PauseCircle, Repeat2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { formatInr } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { RecDto } from "@/server/agent/http";
import { factText, KIND_LABEL, shortDate, showRupee, windowText } from "./format";

function icon(r: RecDto) {
  if (r.kind === "PAUSE") return PauseCircle;
  if (r.kind === "PRODUCT_EXCLUDE") return Package;
  if (r.kind === "CREATIVE_SWAP") return ImageIcon;
  if (r.kind === "FREQUENCY") return Repeat2;
  return r.change.action === "SET_BUDGET" && r.change.direction === "UP" ? ArrowUpRight : ArrowDownRight;
}

function whatChanges(r: RecDto): string {
  const c = r.change;
  if (c.action === "PAUSE") return "Pause this campaign";
  if (c.action === "SET_BUDGET") return `Daily budget ${formatInr(c.from)} to ${formatInr(c.to)}`;
  if (c.action === "EXCLUDE") return "Take this product out of your ads";
  return "Review the ads in this campaign";
}

export function RecommendationCard({ rec, canAct, onChange }: { rec: RecDto; canAct: boolean; onChange: (id: string, patch: Partial<RecDto>) => void }) {
  const [busy, setBusy] = useState<"apply" | "dismiss" | null>(null);
  const [open, setOpen] = useState(false);
  const Icon = icon(rec);
  const review = rec.kind === "CREATIVE_SWAP" || rec.kind === "FREQUENCY";
  const up = rec.change.action === "SET_BUDGET" && rec.change.direction === "UP";
  const upside = rec.evidence.facts.find((f) => f.label.startsWith("Extra sales"));
  const waiting = rec.approval?.state === "WAITING";
  const failed = rec.approval?.state === "FAILED";
  const done = rec.status === "APPLIED";
  const dismissed = rec.status === "DISMISSED";
  const pending = rec.status === "PENDING" && !waiting;

  async function call(kind: "apply" | "dismiss") {
    setBusy(kind);
    try {
      const res = await fetch(`/api/agent/recommendations/${rec.id}/${kind}`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string; state?: string };
      if (!res.ok || body.ok === false) { toast.error(body.error ?? "That did not work. Nothing was changed."); return; }
      if (kind === "dismiss") { onChange(rec.id, { status: "DISMISSED" }); toast.success("Dismissed. Nothing was changed."); return; }
      if (body.state === "WAITING_APPROVAL") onChange(rec.id, { approval: { state: "WAITING", message: null } });
      else onChange(rec.id, { status: "APPLIED" });
      toast.success(body.message ?? "Done.");
    } catch {
      toast.error("We could not reach the server. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className={cn("space-y-3", dismissed && "opacity-60")} aria-label={showRupee(rec.title)}>
      <div className="flex items-start gap-3">
        <div className={cn("mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full", up ? "bg-success/15 text-success" : "bg-warning/15 text-warning")}>
          <Icon size={18} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{KIND_LABEL[rec.kind] ?? rec.kind}</Badge>
            {rec.entity.platform && <Badge tone="neutral">{rec.entity.platform === "META" ? "Meta" : "Google"}</Badge>}
            {done && <Badge tone="success">Done</Badge>}
            {waiting && <Badge tone="warning"><Clock className="mr-1 h-3 w-3" aria-hidden />Waiting for approval</Badge>}
            {failed && <Badge tone="danger">Not applied</Badge>}
            {dismissed && <Badge tone="neutral">Dismissed</Badge>}
          </div>
          <h3 className="mt-1.5 break-words text-base font-semibold leading-snug">{showRupee(rec.title)}</h3>
          <p className="mt-1 text-sm text-muted">{showRupee(rec.explanation)}</p>
        </div>
        <div className="shrink-0 text-right">
          {rec.savings > 0 ? (
            <>
              <p className="text-lg font-semibold tabular-nums text-success">{formatInr(rec.savings)}</p>
              <p className="text-xs text-muted">estimated waste</p>
            </>
          ) : upside ? (
            <>
              <p className="text-lg font-semibold tabular-nums text-success">+{formatInr(upside.value)}/day</p>
              <p className="text-xs text-muted">possible extra sales (estimate)</p>
            </>
          ) : (
            <p className="text-xs text-muted">No saving estimate</p>
          )}
        </div>
      </div>

      <div className="rounded-lg bg-surface2 px-3 py-2 text-sm">
        <span className="text-muted">What changes: </span>
        <span className="font-medium">{whatChanges(rec)}</span>
      </div>

      <div>
        <button
          type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
          className="inline-flex items-center gap-1 rounded text-sm font-medium text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ChevronDown size={14} className={cn("transition-transform", open && "rotate-180")} aria-hidden /> {open ? "Hide the numbers" : "Show the numbers"}
        </button>
        {open && (
          <div className="mt-2 space-y-3">
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {rec.evidence.facts.map((f) => (
                <div key={f.label} className="rounded-lg border border-border px-3 py-2">
                  <dt className="text-xs text-muted">{f.label}</dt>
                  <dd className="text-sm font-semibold tabular-nums">{factText(f)}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted">Checked {windowText(rec.evidence.window)}. {rec.evidence.basis}</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <caption className="sr-only">Day by day numbers behind this suggestion</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted">
                    <th scope="col" className="py-1.5 pr-3 font-medium">Day</th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">Spent</th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">Sales</th>
                    <th scope="col" className="py-1.5 pr-3 text-right font-medium">Sales value</th>
                    <th scope="col" className="py-1.5 text-right font-medium">Estimated waste</th>
                  </tr>
                </thead>
                <tbody>
                  {rec.evidence.rows.map((r) => (
                    <tr key={r.label} className="border-b border-border/60 last:border-0">
                      <th scope="row" className="py-1.5 pr-3 text-left font-normal">{shortDate(r.label)}</th>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{formatInr(r.spend)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{r.purchases}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{formatInr(r.revenue)}</td>
                      <td className="py-1.5 text-right tabular-nums">{formatInr(r.saving)}</td>
                    </tr>
                  ))}
                </tbody>
                {rec.savings > 0 && (
                  <tfoot>
                    <tr className="font-medium">
                      <th scope="row" className="py-1.5 pr-3 text-left">Total</th>
                      <td colSpan={3} />
                      <td className="py-1.5 text-right tabular-nums">{formatInr(rec.savings)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        )}
      </div>

      {(pending || waiting || failed) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          {pending && canAct && (
            <>
              <Button onClick={() => call("apply")} disabled={busy !== null} aria-label={`${review ? "Mark as done" : "Apply"}: ${showRupee(rec.title)}`}>
                {busy === "apply" ? "Working..." : review ? "Mark as done" : "Apply"}
              </Button>
              <Button variant="secondary" onClick={() => call("dismiss")} disabled={busy !== null} aria-label={`Dismiss: ${showRupee(rec.title)}`}>
                {busy === "dismiss" ? "Working..." : "Dismiss"}
              </Button>
              <span className="text-xs text-muted">{review ? "We cannot change creatives for you. Do it in Creatives." : "Applying sends it for approval first. Nothing changes on your ad account until you approve."}</span>
            </>
          )}
          {pending && !canAct && <span className="text-xs text-muted">You can look but not change things. Ask a Marketer or Admin to apply this.</span>}
          {waiting && <Link href="/rules" className="text-sm font-medium text-accent hover:underline">Open Rules to approve</Link>}
          {failed && <span className="text-xs text-danger">{rec.approval?.message ?? "It could not be applied."} Run the report again for a fresh suggestion.</span>}
          {review && <Link href="/creative-manager/assets" className="ml-auto text-sm font-medium text-accent hover:underline">Open Creatives</Link>}
        </div>
      )}
      {done && <p className="flex items-center gap-1.5 border-t border-border pt-3 text-sm text-success"><CheckCircle2 size={15} aria-hidden /> Handled.</p>}
    </Card>
  );
}
