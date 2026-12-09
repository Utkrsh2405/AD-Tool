"use client";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Search, CheckCircle2, AlertCircle } from "lucide-react";
import { compile, FORMULA_FUNCTIONS } from "@/lib/formula/index";
import { cn } from "@/lib/utils";

export interface VarGroup {
  group: string;
  vars: { key: string; label: string }[];
}

const GROUP_LABEL: Record<string, string> = {
  sales: "Sales",
  spend: "Ad spend",
  efficiency: "Efficiency",
  customers: "Customers",
  india: "India",
  custom: "Your metrics",
};

export function groupLabel(g: string) {
  return GROUP_LABEL[g] ?? g;
}

const TOKEN = /(\d+(?:\.\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|(.)/g;
const typed = "w-full whitespace-pre-wrap break-words rounded-lg border px-3 py-2 font-mono text-sm leading-6";

/** Colours each piece of the formula and underlines the part the parser complains about. */
function highlight(value: string, known: Set<string>, fns: Set<string>, errPos: number | null): ReactNode[] {
  const out: ReactNode[] = [];
  let m: RegExpExecArray | null;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(value))) {
    const [t, num, word] = m;
    const bad = errPos != null && errPos >= m.index && errPos < m.index + t.length;
    let cls = "text-muted";
    if (num) cls = "text-success";
    else if (word) {
      const next = value.slice(m.index + t.length).trimStart()[0];
      if (next === "(" && fns.has(word.toLowerCase())) cls = "text-warning";
      else if (known.has(word)) cls = "text-accent font-medium";
      else if (!["and", "or", "not"].includes(word)) cls = "text-danger";
    } else if (t.trim()) cls = "text-fg";
    out.push(
      <span key={m.index} className={cn(cls, bad && "underline decoration-danger decoration-wavy underline-offset-4")}>
        {t}
      </span>,
    );
  }
  return out;
}

interface Suggestion { text: string; label: string; kind: "variable" | "function"; insert: string }

/** Textarea with syntax colours, error squiggle, autocomplete popover, searchable variable browser and function help. */
export function FormulaEditor({
  value,
  onChange,
  groups,
  constantNames,
  id = "formula",
}: {
  value: string;
  onChange: (v: string) => void;
  groups: VarGroup[];
  constantNames: string[];
  id?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [q, setQ] = useState("");

  const allowed = useMemo(() => [...groups.flatMap((g) => g.vars.map((v) => v.key)), ...constantNames], [groups, constantNames]);
  const known = useMemo(() => new Set(allowed), [allowed]);
  const fns = useMemo(() => new Set(FORMULA_FUNCTIONS.map((f) => f.name.toLowerCase())), []);
  const result = useMemo(() => (value.trim() ? compile(value, allowed) : null), [value, allowed]);
  const error = result && !result.ok ? result : null;

  const all = useMemo<Suggestion[]>(() => {
    const labels = new Map(groups.flatMap((g) => g.vars.map((v) => [v.key, v.label] as const)));
    return [
      ...allowed.map((k) => ({ text: k, label: labels.get(k) ?? "your constant", kind: "variable" as const, insert: k })),
      ...FORMULA_FUNCTIONS.map((f) => ({ text: f.name, label: f.description, kind: "function" as const, insert: `${f.name}(` })),
    ];
  }, [allowed, groups]);

  const word = /[A-Za-z_][A-Za-z0-9_]*$/.exec(value.slice(0, caret))?.[0] ?? "";
  const suggestions = useMemo(() => {
    if (!word || !focused || dismissed) return [];
    const w = word.toLowerCase();
    return all.filter((s) => s.text.toLowerCase().includes(w) && s.text !== word).sort((a, b) => Number(b.text.toLowerCase().startsWith(w)) - Number(a.text.toLowerCase().startsWith(w))).slice(0, 6);
  }, [all, word, focused, dismissed]);

  function replaceAt(start: number, end: number, text: string) {
    onChange(value.slice(0, start) + text + value.slice(end));
    const pos = start + text.length;
    setCaret(pos);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  }
  const accept = (s: Suggestion) => replaceAt(caret - word.length, caret, s.insert);
  const insert = (text: string) => {
    const el = ref.current;
    replaceAt(el?.selectionStart ?? value.length, el?.selectionEnd ?? value.length, text);
  };

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!suggestions.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % suggestions.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + suggestions.length) % suggestions.length); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); accept(suggestions[Math.min(active, suggestions.length - 1)]!); }
    else if (e.key === "Escape") { e.preventDefault(); setDismissed(true); }
  }

  const needle = q.trim().toLowerCase();
  const shownGroups = [
    ...(constantNames.length ? [{ group: "Your constants", vars: constantNames.map((k) => ({ key: k, label: k })) }] : []),
    ...groups.map((g) => ({ group: groupLabel(g.group), vars: g.vars })),
  ]
    .map((g) => ({ ...g, vars: g.vars.filter((v) => !needle || v.key.toLowerCase().includes(needle) || v.label.toLowerCase().includes(needle)) }))
    .filter((g) => g.vars.length);

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={id} className="mb-1 block text-sm text-muted">Formula</label>
        <div className="relative">
          <div className="grid">
            <pre aria-hidden className={cn(typed, "pointer-events-none col-start-1 row-start-1 min-h-[5.5rem] border-transparent bg-card")}>
              {value ? highlight(value, known, fns, error?.position ?? null) : <span className="text-muted">(net_sales * gross_margin - ad_spend) / ad_spend</span>}
              {"\n"}
            </pre>
            <textarea
              id={id}
              ref={ref}
              value={value}
              onChange={(e) => { onChange(e.target.value); setCaret(e.target.selectionStart); setDismissed(false); setActive(0); }}
              onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={onKey}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={!!error}
              aria-describedby={`${id}-status`}
              aria-autocomplete="list"
              aria-expanded={suggestions.length > 0}
              aria-controls={`${id}-list`}
              className={cn(
                typed, "col-start-1 row-start-1 resize-none overflow-hidden bg-transparent text-transparent caret-fg transition-colors focus:outline-none focus:ring-2",
                error ? "border-danger/60 focus:ring-danger/20" : "border-border focus:border-accent focus:ring-ring/25",
              )}
            />
          </div>
          {suggestions.length > 0 && (
            <ul id={`${id}-list`} role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-auto rounded-lg border border-border bg-card p-1 shadow-lg animate-fade-in">
              {suggestions.map((s, i) => (
                <li key={s.text + s.kind} role="option" aria-selected={i === active}
                  onMouseDown={(e) => { e.preventDefault(); accept(s); }}
                  className={cn("flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-sm", i === active && "bg-surface2")}>
                  <span className={cn("font-mono", s.kind === "function" ? "text-warning" : "text-accent")}>{s.text}{s.kind === "function" && "()"}</span>
                  <span className="truncate text-xs text-muted">{s.label}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p id={`${id}-status`} aria-live="polite" className={cn("mt-1 flex min-h-5 items-center gap-1 text-xs", error ? "text-danger" : "text-success")}>
          {error ? <><AlertCircle size={12} />{error.error}{error.position != null ? ` (character ${error.position + 1})` : ""}</> : result ? <><CheckCircle2 size={12} />Formula looks good.</> : <span className="text-muted">Start typing a name like net_sales and pick from the list.</span>}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-muted">Tap a number to add it</p>
          <label className="relative block w-full sm:w-56">
            <span className="sr-only">Search numbers</span>
            <Search size={13} className="pointer-events-none absolute left-2.5 top-2.5 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. margin"
              className="w-full rounded-lg border border-border bg-card py-1.5 pl-8 pr-2 text-xs focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" />
          </label>
        </div>
        {shownGroups.length === 0 && <p className="text-xs text-muted">Nothing matches &ldquo;{q}&rdquo;.</p>}
        {shownGroups.map((g) => (
          <Chips key={g.group} label={g.group} items={g.vars} onPick={insert} />
        ))}
      </div>

      <details className="rounded-lg border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">Functions you can use</summary>
        <ul className="mt-2 space-y-1.5 text-xs">
          {FORMULA_FUNCTIONS.map((f) => (
            <li key={f.name}>
              <button type="button" onClick={() => insert(`${f.name}(`)} className="rounded bg-surface2 px-1 font-mono text-warning hover:underline">{f.signature}</button>{" "}
              <span className="text-muted">{f.description}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Chips({ label, items, onPick }: { label: string; items: { key: string; label: string }[]; onPick: (k: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-full text-xs text-muted sm:w-24">{label}</span>
      {items.map((v) => (
        <button
          key={v.key}
          type="button"
          title={v.label}
          onClick={() => onPick(v.key)}
          className="rounded-full border border-border bg-card px-2 py-0.5 font-mono text-xs transition-colors hover:border-accent hover:bg-surface2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {v.key}
          <span className="ml-1 font-sans text-muted">{v.label}</span>
        </button>
      ))}
    </div>
  );
}
