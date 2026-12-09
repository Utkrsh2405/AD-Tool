"use client";
import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

/** Six boxes. Supports paste, auto-advance, backspace and arrow keys. `value` is the digits typed so far. */
export function OtpInput({ value, onChange, onComplete, disabled, invalid, label = "6-digit code" }: {
  value: string;
  onChange: (v: string) => void;
  onComplete?: (v: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  label?: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");

  function set(next: string, focusAt?: number) {
    const v = next.replace(/\D/g, "").slice(0, 6);
    onChange(v);
    const at = focusAt ?? Math.min(v.length, 5);
    requestAnimationFrame(() => refs.current[at]?.focus());
    if (v.length === 6) onComplete?.(v);
  }
  function onInput(i: number, raw: string) {
    const d = raw.replace(/\D/g, "");
    if (!d) return;
    if (d.length > 1) return set(value.slice(0, i) + d + value.slice(i + d.length));
    set(value.slice(0, i) + d + value.slice(i + 1), i + 1);
  }
  function onKey(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      e.preventDefault();
      if (digits[i]) set(value.slice(0, i) + value.slice(i + 1), i);
      else if (i > 0) set(value.slice(0, i - 1) + value.slice(i), i - 1);
    } else if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus();
    else if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus();
  }
  function onPaste(e: ClipboardEvent) {
    const t = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!t) return;
    e.preventDefault();
    set(t);
  }
  return (
    <div role="group" aria-label={label} className="flex justify-between gap-2" onPaste={onPaste}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          value={d}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={6}
          disabled={disabled}
          aria-label={`${label}, digit ${i + 1}`}
          aria-invalid={invalid || undefined}
          onChange={(e) => onInput(i, e.target.value)}
          onKeyDown={(e) => onKey(i, e)}
          onFocus={(e) => e.target.select()}
          className={cn(
            "h-12 w-full min-w-0 rounded-lg border bg-card text-center text-lg font-semibold tabular-nums text-fg transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25 disabled:opacity-60",
            invalid ? "border-danger" : "border-muted/50",
          )}
        />
      ))}
    </div>
  );
}
