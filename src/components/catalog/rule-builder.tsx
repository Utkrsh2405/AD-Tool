"use client";
import { useId } from "react";
import type { Group, Rule, RuleTree } from "@/lib/productsets";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { RuleRow, defaultRule } from "./rule-row";
import type { Suggestions } from "./types";

const MAX_DEPTH = 3;
type Node = Rule | Group;
const isGroup = (n: Node): n is Group => "op" in n;

function GroupEditor({
  group, depth, onChange, onRemove, suggestions, id,
}: { group: Group; depth: number; onChange: (g: Group) => void; onRemove?: () => void; suggestions: Suggestions; id: string }) {
  const setRules = (rules: Node[]) => onChange({ ...group, rules });
  const replace = (i: number, n: Node) => setRules(group.rules.map((r, j) => (j === i ? n : r)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= group.rules.length) return;
    const next = [...group.rules];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setRules(next);
  };
  const remove = (i: number) => setRules(group.rules.filter((_, j) => j !== i));

  return (
    <div className={cn("space-y-3 rounded-xl border border-border p-3", depth > 0 && "bg-surface2/50")}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Match products that meet</span>
        <div className="inline-flex overflow-hidden rounded-lg border border-border" role="radiogroup" aria-label="All or any">
          {(["AND", "OR"] as const).map((op) => (
            <button
              key={op} type="button" role="radio" aria-checked={group.op === op}
              tabIndex={group.op === op ? 0 : -1}
              onClick={() => onChange({ ...group, op })}
              onKeyDown={(e) => {
                if (["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(e.key)) {
                  e.preventDefault();
                  const nextOp = op === "AND" ? "OR" : "AND";
                  onChange({ ...group, op: nextOp });
                  const sib = e.currentTarget.parentElement?.querySelectorAll("button");
                  sib?.[nextOp === "AND" ? 0 : 1]?.focus();
                }
              }}
              className={cn("px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40", group.op === op ? "bg-accent text-accentFg" : "bg-card text-muted hover:text-fg")}
            >
              {op === "AND" ? "All of these" : "Any of these"}
            </button>
          ))}
        </div>
        {onRemove && <Button type="button" variant="ghost" className="ml-auto px-2" onClick={() => { if (group.rules.length === 0 || window.confirm(`Remove this group and its ${group.rules.length} rule(s)?`)) onRemove(); }} aria-label={`Remove group of ${group.rules.length} rule(s)`}>Remove group</Button>}
      </div>
      <ul className="space-y-3">
        {group.rules.map((n, i) => (
          <li key={i} className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase text-muted">{i > 0 ? (group.op === "AND" ? "and" : "or") : " "}</span>
              {group.rules.length > 1 && (
                <span className="flex gap-0.5">
                  <button type="button" aria-label={`Move rule ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} className="rounded px-1.5 text-muted transition-colors hover:bg-surface2 hover:text-fg disabled:opacity-30">&uarr;</button>
                  <button type="button" aria-label={`Move rule ${i + 1} down`} disabled={i === group.rules.length - 1} onClick={() => move(i, 1)} className="rounded px-1.5 text-muted transition-colors hover:bg-surface2 hover:text-fg disabled:opacity-30">&darr;</button>
                </span>
              )}
            </div>
            {isGroup(n) ? (
              <GroupEditor group={n} depth={depth + 1} suggestions={suggestions} id={`${id}-${i}`} onChange={(g) => replace(i, g)} onRemove={() => remove(i)} />
            ) : (
              <RuleRow rule={n} id={`${id}-${i}`} suggestions={suggestions} onChange={(r) => replace(i, r)} onRemove={() => remove(i)} />
            )}
          </li>
        ))}
      </ul>
      {group.rules.length === 0 && <p className="text-sm text-muted">No rules yet. Without rules every active product matches.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => setRules([...group.rules, defaultRule()])}>+ Add rule</Button>
        {depth + 1 < MAX_DEPTH && (
          <Button type="button" variant="ghost" onClick={() => setRules([...group.rules, { op: group.op === "AND" ? "OR" : "AND", rules: [defaultRule()] }])}>
            + Add group
          </Button>
        )}
      </div>
    </div>
  );
}

export function RuleBuilder({ value, onChange, suggestions }: { value: RuleTree; onChange: (t: RuleTree) => void; suggestions: Suggestions }) {
  const id = useId();
  return <GroupEditor group={value} depth={0} onChange={onChange} suggestions={suggestions} id={id} />;
}
