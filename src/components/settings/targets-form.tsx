"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { toast } from "@/components/ui/toast";
import { formatInr } from "@/lib/format";
import { saveTargetAction } from "@/server/settings/targets";

type P = "TOTAL" | "META" | "GOOGLE";
export type TargetValues = Record<P, { spendBudget: string; revenueTarget: string; roasTarget: string }>;
export type Actuals = Record<P, { spend: number; revenue: number }>;
const LABEL: Record<P, string> = { TOTAL: "All ads combined", META: "Meta", GOOGLE: "Google" };

function shift(month: string, by: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}
function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}
const n = (s: string) => {
  const v = Number(s.replace(/[,\s₹]/g, ""));
  return s.trim() !== "" && Number.isFinite(v) ? v : null;
};

/** Live "are you on track?" read-out from the numbers typed into the card. */
function Pacing({ vals, actual, day, days }: { vals: TargetValues[P]; actual: Actuals[P]; day: number; days: number }) {
  const budget = n(vals.spendBudget);
  const goal = n(vals.revenueTarget);
  const roasGoal = n(vals.roasTarget);
  if (day === 0) return <p className="rounded-lg bg-surface2 p-3 text-xs text-muted">This month has not started, so there is nothing to compare yet.</p>;
  const f = day / days;
  const projSpend = actual.spend / f;
  const projRev = actual.revenue / f;
  const roas = actual.spend > 0 ? actual.revenue / actual.spend : null;
  const rows: { label: string; used: number; of: number | null; note: string; tone: "ok" | "warn" }[] = [];
  if (budget) rows.push({ label: "Spend", used: actual.spend, of: budget, note: `On track to spend ${formatInr(projSpend, { compact: true })}`, tone: projSpend > budget * 1.05 ? "warn" : "ok" });
  if (goal) rows.push({ label: "Sales", used: actual.revenue, of: goal, note: `On track for ${formatInr(projRev, { compact: true })}`, tone: projRev < goal * 0.95 ? "warn" : "ok" });
  return (
    <div className="space-y-3 rounded-lg bg-surface2 p-3 text-xs" aria-live="polite">
      <div className="font-medium text-muted">Pacing, day {day} of {days}</div>
      {rows.length === 0 && roasGoal == null && <p className="text-muted">Enter a budget or goal above to see how you are tracking.</p>}
      {rows.map((r) => (
        <div key={r.label} className="space-y-1">
          <div className="flex justify-between"><span>{r.label}: {formatInr(r.used, { compact: true })} of {formatInr(r.of ?? 0, { compact: true })}</span><span>{Math.round((r.used / (r.of ?? 1)) * 100)}%</span></div>
          <Progress value={Math.min(100, (r.used / (r.of ?? 1)) * 100)} />
          <div className={r.tone === "warn" ? "text-warning" : "text-success"}>{r.note}</div>
        </div>
      ))}
      {roasGoal != null && (
        <div className={roas != null && roas < roasGoal ? "text-warning" : "text-success"}>
          ROAS so far: {roas == null ? "no spend yet" : `${roas.toFixed(2)}x (goal ${roasGoal}x)`}
        </div>
      )}
    </div>
  );
}

export function TargetsForm({
  month, currentMonth, values, canEdit, actuals, dayOfMonth, daysInMonth,
}: {
  month: string; currentMonth: string; values: TargetValues; canEdit: boolean; actuals: Actuals; dayOfMonth: number; daysInMonth: number;
}) {
  const [vals, setVals] = useState(values);
  const [saved, setSaved] = useState(values);
  const [pending, start] = useTransition();

  const set = (p: P, k: keyof TargetValues[P], v: string) => setVals((s) => ({ ...s, [p]: { ...s[p], [k]: v } }));
  const dirty = (p: P) => JSON.stringify(vals[p]) !== JSON.stringify(saved[p]);
  const save = (p: P) =>
    start(async () => {
      const r = await saveTargetAction({ month, platform: p, ...vals[p] });
      if (r.ok) { toast.success(`${LABEL[p]} target saved for ${monthLabel(month)}.`); setSaved((s) => ({ ...s, [p]: vals[p] })); }
      else toast.error(r.message);
    });
  const maxMonth = `${Number(currentMonth.slice(0, 4)) + 2}-12`;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2" role="group" aria-label="Choose month">
        <Link href={`?month=${shift(month, -1)}`} aria-label="Previous month" className={buttonClass("secondary", "!px-2")}><ChevronLeft size={16} /></Link>
        <div className="min-w-40 text-center text-base font-semibold" aria-live="polite">{monthLabel(month)}</div>
        {shift(month, 1) <= maxMonth ? (
          <Link href={`?month=${shift(month, 1)}`} aria-label="Next month" className={buttonClass("secondary", "!px-2")}><ChevronRight size={16} /></Link>
        ) : <span className={buttonClass("secondary", "!px-2 pointer-events-none opacity-40")} aria-hidden><ChevronRight size={16} /></span>}
        {month !== currentMonth && <Link href="?" className={buttonClass("ghost")}>This month</Link>}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {(Object.keys(LABEL) as P[]).map((p) => (
          <Card key={p} className="space-y-3">
            <h3 className="text-sm font-semibold">{LABEL[p]}</h3>
            <label className="block space-y-1 text-sm">
              <span className="text-muted">Spend budget (₹)</span>
              <Input inputMode="decimal" disabled={!canEdit} value={vals[p].spendBudget} onChange={(e) => set(p, "spendBudget", e.target.value)} placeholder="e.g. 500000" />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted">Sales target (₹)</span>
              <Input inputMode="decimal" disabled={!canEdit} value={vals[p].revenueTarget} onChange={(e) => set(p, "revenueTarget", e.target.value)} placeholder="e.g. 2500000" />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted">ROAS target (x)</span>
              <Input inputMode="decimal" disabled={!canEdit} value={vals[p].roasTarget} onChange={(e) => set(p, "roasTarget", e.target.value)} placeholder="e.g. 4" />
            </label>
            <Pacing vals={vals[p]} actual={actuals[p]} day={dayOfMonth} days={daysInMonth} />
            {canEdit && (
              <Button className="w-full" disabled={pending || !dirty(p)} onClick={() => save(p)}>
                {pending ? "Saving…" : dirty(p) ? "Save" : "Saved"}
              </Button>
            )}
          </Card>
        ))}
      </div>
      {!canEdit && <p className="text-sm text-muted">Only admins can change targets.</p>}
    </div>
  );
}
