"use client";
import { useState, useTransition } from "react";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { deleteSchedule, toggleSchedule } from "@/app/(app)/reports/actions";

export interface ScheduleRow {
  id: string;
  report: string;
  when: string;
  formats: string;
  recipients: string;
  hasWebhook: boolean;
  enabled: boolean;
  last: string;
}

export function SchedulesList({ rows, canEdit, isAdmin }: { rows: ScheduleRow[]; canEdit: boolean; isAdmin: boolean }) {
  const [confirm, setConfirm] = useState<ScheduleRow | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<{ ok: boolean; error?: string }>, okMsg: string) =>
    start(async () => {
      try {
        const r = await f();
        if (r.ok) toast.success(okMsg); else toast.error(r.error ?? "Something went wrong.");
      } catch { toast.error("Something went wrong. Please try again."); }
    });

  if (!rows.length) return <EmptyState icon={CalendarClock} title="No schedules yet" description="Use Schedule on any report above to get it by email every day, week or month." className="py-8" />;
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-border rounded-lg border border-border">
        {rows.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{s.report} <span className="font-normal text-muted">- {s.when}</span></p>
              <p className="truncate text-xs text-muted">{s.formats}{s.recipients ? ` to ${s.recipients}` : ""}{s.hasWebhook ? " + Sheets sync" : ""}. Last sent: {s.last}</p>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${s.enabled ? "bg-success/10 text-success" : "bg-surface2 text-muted"}`}>{s.enabled ? "On" : "Paused"}</span>
            {canEdit && <Button variant="ghost" disabled={pending} onClick={() => run(() => toggleSchedule(s.id, !s.enabled), s.enabled ? "Schedule paused." : "Schedule resumed.")}>{s.enabled ? "Pause" : "Resume"}</Button>}
            {isAdmin && <Button variant="danger" disabled={pending} onClick={() => setConfirm(s)}>Delete</Button>}
          </li>
        ))}
      </ul>
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} danger busy={pending} confirmLabel="Delete schedule" title="Delete this schedule?"
        description={confirm ? `${confirm.report} (${confirm.when}) will stop being sent. Past downloads are kept.` : undefined}
        onConfirm={() => { const id = confirm?.id; setConfirm(null); if (id) run(() => deleteSchedule(id), "Schedule deleted."); }} />
    </div>
  );
}
