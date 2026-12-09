"use client";

import { useState, type ReactNode } from "react";
import { Copy, History, Pencil, Plus, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ENTITY_LABELS, type RuleEntityType } from "@/lib/rules/catalogues";

export interface RuleShellItem {
  id: string;
  name: string;
  isEnabled: boolean;
  /** Optional one-line plain-English summary shown under the name. */
  summary?: string;
  /** Small status chips shown beside the name (for example "Asks first" or "2 waiting"). */
  badges?: ReactNode;
}

export interface RuleShellProps {
  entityType: RuleEntityType;
  rules: RuleShellItem[];
  loading?: boolean;
  error?: string | null;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onHistory: (id: string) => void;
  onDuplicate: (id: string) => void | Promise<void>;
  /** Should resolve on success and throw on failure; the toggle reverts on failure. */
  onToggle: (id: string, enabled: boolean) => void | Promise<void>;
  addLabel?: string;
  /** Extra per-rule buttons (for example "What would happen?") shown under the summary. */
  renderExtra?: (rule: RuleShellItem) => ReactNode;
  /** Hide the Add button and the edit / duplicate icons for read-only users. */
  readOnly?: boolean;
}

const iconBtn =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

/** Generic rule list: name, on/off toggle, edit / history / duplicate icons, Add Rule button, empty state. */
export function RuleShell(p: RuleShellProps) {
  const label = ENTITY_LABELS[p.entityType];
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [localError, setLocalError] = useState<string | null>(null);

  async function toggle(r: RuleShellItem, v: boolean) {
    setPending((s) => ({ ...s, [r.id]: v }));
    setLocalError(null);
    try {
      await p.onToggle(r.id, v);
    } catch {
      setLocalError(`Could not update "${r.name}". Please try again.`);
    } finally {
      setPending((s) => {
        const n = { ...s };
        delete n[r.id];
        return n;
      });
    }
  }

  const error = p.error ?? localError;
  return (
    <section aria-label={`Rules for ${label.plural}`} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-fg">Rules for {label.plural}</h2>
        {!p.readOnly && (
          <Button onClick={p.onAdd} aria-label={`Add a rule for ${label.plural}`}>
            <Plus size={16} aria-hidden /> {p.addLabel ?? "Add Rule"}
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      )}

      {p.loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading rules">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : p.rules.length === 0 ? (
        <EmptyState
          icon={Zap}
          title="No rules yet"
          description={`Rules watch your ${label.plural} and act for you, for example by pausing the ones that lose money.`}
          actions={p.readOnly ? undefined : <Button onClick={p.onAdd}>Add your first rule</Button>}
        />
      ) : (
        <ul className="space-y-2">
          {p.rules.map((r) => {
            const enabled = pending[r.id] ?? r.isEnabled;
            return (
              <li key={r.id}>
                <Card className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap sm:p-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-fg">{r.name}</p>
                      {r.badges}
                    </div>
                    {r.summary && <p className="text-xs text-muted sm:line-clamp-2">{r.summary}</p>}
                    {p.renderExtra?.(r)}
                  </div>
                  <Switch checked={enabled} onChange={(v) => toggle(r, v)} label={`${enabled ? "Turn off" : "Turn on"} rule ${r.name}`} disabled={r.id in pending || p.readOnly} />
                  <div className="flex items-center gap-1">
                    {!p.readOnly && (
                      <button type="button" className={iconBtn} onClick={() => p.onEdit(r.id)} aria-label={`Edit rule ${r.name}`} title="Edit">
                        <Pencil size={16} aria-hidden />
                      </button>
                    )}
                    <button type="button" className={iconBtn} onClick={() => p.onHistory(r.id)} aria-label={`See history of rule ${r.name}`} title="History">
                      <History size={16} aria-hidden />
                    </button>
                    {!p.readOnly && (
                      <button type="button" className={iconBtn} onClick={() => void p.onDuplicate(r.id)} aria-label={`Duplicate rule ${r.name}`} title="Duplicate">
                        <Copy size={16} aria-hidden />
                      </button>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
