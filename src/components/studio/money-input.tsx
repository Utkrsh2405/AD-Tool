"use client";
import { useEffect, useState } from "react";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { cn } from "@/lib/utils";
import { fieldClass } from "@/components/ui/input";

/** Rupee input. Shows lakh grouping while typing; reports a plain number (rupees) or null. Warns above `cap`. */
export function MoneyInput({ value, onChange, label, id, min = 0, cap, capLabel = "daily limit", disabled }: {
  value: number | null; onChange: (v: number | null) => void; label: string; id?: string;
  min?: number; cap?: number; capLabel?: string; disabled?: boolean;
}) {
  const [text, setText] = useState(value === null ? "" : formatNumberIndian(value));
  useEffect(() => {
    const parsed = text === "" ? null : Number(text.replace(/,/g, ""));
    if (parsed !== value) setText(value === null ? "" : formatNumberIndian(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const over = cap !== undefined && value !== null && value > cap;
  const low = value !== null && value < min;
  return (
    <div>
      <div className="relative">
        <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">₹</span>
        <input
          id={id} aria-label={label} inputMode="decimal" disabled={disabled} value={text} placeholder="0"
          aria-invalid={over || low || undefined}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^0-9.]/g, "");
            if (raw === "") { setText(""); onChange(null); return; }
            const n = Number(raw);
            if (!Number.isFinite(n)) return;
            const [i, d] = raw.split(".");
            setText(formatNumberIndian(Number(i || 0)) + (d !== undefined ? "." + d.slice(0, 2) : ""));
            onChange(n);
          }}
          className={cn(fieldClass, "pl-7 tabular-nums", (over || low) && "border-danger")}
        />
      </div>
      {value !== null && value >= 1e5 && <p className="mt-1 text-xs text-muted">{formatInr(value, { compact: true })}</p>}
      {over && <p role="alert" className="mt-1 text-xs text-danger">That is above your {capLabel} of {formatInr(cap!)}.</p>}
      {low && <p role="alert" className="mt-1 text-xs text-danger">Enter at least {formatInr(min)}.</p>}
    </div>
  );
}
