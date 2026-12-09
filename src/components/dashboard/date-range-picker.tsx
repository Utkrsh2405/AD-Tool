"use client";
import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PRESETS, activePreset, formatDay, presetRange, type PresetKey } from "./presets";
import { Popover } from "./popover";

const LONG: Record<PresetKey, string> = {
  today: "Today", yesterday: "Yesterday", "7d": "Last 7 days", "30d": "Last 30 days",
  mtd: "This month", last_month: "Last month", qtd: "This quarter", fy: "This financial year",
};

interface Props {
  from: string;
  to: string;
  tz: string;
  today: string;
  onChange: (r: { from: string; to: string }) => void;
}

export function DateRangePicker({ from, to, tz, today, onChange }: Props) {
  const active = activePreset(from, to, tz);
  const span = from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`;
  const label = `${active ? LONG[active] : "Custom"} · ${span}`;
  return (
    <Popover label={`Date range: ${label}`} active trigger={<><CalendarDays size={15} className="text-muted" aria-hidden /><span className="max-w-[15rem] truncate sm:max-w-none">{label}</span><ChevronDown size={14} className="text-muted" aria-hidden /></>}>
      {(close) => <Panel from={from} to={to} tz={tz} today={today} active={active} onChange={(r) => { onChange(r); close(); }} />}
    </Popover>
  );
}

function Panel({ from, to, tz, today, active, onChange }: Props & { active: PresetKey | null }) {
  const [draft, setDraft] = useState({ from, to });
  const future = draft.from > today || draft.to > today;
  const invalid = !draft.from || !draft.to || draft.from > draft.to;
  const input = "w-full rounded-lg border border-border bg-bg px-2 py-1.5 text-sm text-fg";
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Quick ranges">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={active === p.key}
            onClick={() => onChange(presetRange(p.key, tz))}
            className={cn("rounded-lg border px-2.5 py-1.5 text-left text-sm transition-colors", active === p.key ? "border-accent bg-accent/10 font-medium text-accent" : "border-border text-fg hover:bg-surface2")}
          >
            {LONG[p.key]}
          </button>
        ))}
      </div>
      <div className="border-t border-border pt-3">
        <p className="mb-1.5 text-xs font-medium text-muted">Or pick your own dates</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-muted">From<input type="date" value={draft.from} max={today} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className={input} /></label>
          <label className="text-xs text-muted">To<input type="date" value={draft.to} max={today} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className={input} /></label>
        </div>
        {future && <p role="alert" className="mt-1.5 text-xs text-danger">Dates can't be in the future. Pick today or earlier.</p>}
        {!future && draft.from > draft.to && <p role="alert" className="mt-1.5 text-xs text-danger">Start date must be before the end date.</p>}
        <Button className="mt-2 w-full" disabled={invalid || future} onClick={() => onChange(draft)}>Apply dates</Button>
      </div>
    </div>
  );
}
