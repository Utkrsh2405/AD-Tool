"use client";
import { useState } from "react";
import { Input } from "@/components/ui/input";

/** Click-to-edit number. Calls onCommit with the new value; Escape cancels. */
export function InlineNumber({
  value,
  onCommit,
  disabled,
  prefix = "",
  label,
}: {
  value: number | null;
  onCommit: (v: number) => void;
  disabled?: boolean;
  prefix?: string;
  label: string;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const shown = value == null ? "-" : `${prefix}${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value)}`;

  if (!editing || disabled) {
    return (
      <button
        type="button"
        disabled={disabled}
        aria-label={`Edit ${label}`}
        onClick={() => {
          setText(value == null ? "" : String(value));
          setEditing(true);
        }}
        className="rounded px-1.5 py-0.5 text-right tabular-nums hover:bg-border/50 disabled:cursor-default disabled:hover:bg-transparent"
      >
        {shown}
      </button>
    );
  }
  const commit = () => {
    setEditing(false);
    const n = Number(text);
    if (text.trim() !== "" && Number.isFinite(n) && n !== value) onCommit(n);
  };
  return (
    <Input
      autoFocus
      inputMode="decimal"
      aria-label={label}
      className="h-8 w-24 px-2 py-1 text-right"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setEditing(false);
      }}
    />
  );
}
