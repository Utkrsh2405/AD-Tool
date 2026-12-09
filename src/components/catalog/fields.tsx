"use client";
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "rounded-lg border border-border bg-card px-2.5 py-2 text-sm text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20",
        className,
      )}
      {...p}
    />
  );
}

/** Text input that keeps what the user typed while the parent normalises the value. */
export function DraftInput({
  value, onCommit, equal = (a, b) => a === b, ...p
}: { value: string; onCommit: (v: string) => void; equal?: (a: string, b: string) => boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [draft, setDraft] = useState(value);
  const ref = useRef(draft);
  useEffect(() => {
    if (!equal(value, ref.current)) {
      ref.current = value;
      setDraft(value);
    }
  }, [value, equal]);
  return (
    <Input
      value={draft}
      onChange={(e) => {
        ref.current = e.target.value;
        setDraft(e.target.value);
        onCommit(e.target.value);
      }}
      {...p}
    />
  );
}
