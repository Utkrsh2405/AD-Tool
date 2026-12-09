"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Play, Pencil, Trash2, Plus, Sparkles, Zap, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { deleteRule, runNow, toggleRule } from "@/server/rules/actions";
import type { RuleDraft, RuleTemplate } from "@/server/rules/templates";
import { RuleBuilder } from "./rule-builder";
import { ApprovalInbox, HistoryTable, type RunView } from "./runs";
import { describeRule } from "./rule-sentence";

export type { RunView };
export interface RuleView { id: string; isEnabled: boolean; draft: RuleDraft }
type DryRun = { name: string; note: string; items: { name: string; why: string; action: string }[] };

export function RulesClient(p: { rules: RuleView[]; runs: RunView[]; templates: RuleTemplate[]; canEdit: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ id?: string; draft: RuleDraft } | null>(null);
  const [tab, setTab] = useState("rules");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dry, setDry] = useState<DryRun | null>(null);
  const [del, setDel] = useState<RuleView | null>(null);
  const pendingRuns = p.runs.filter((r) => r.status === "PENDING_APPROVAL");
  const past = p.runs.filter((r) => r.status !== "PENDING_APPROVAL");

  async function preview(r: RuleView) {
    setBusyId(r.id);
    const x = await runNow(r.id);
    setBusyId(null);
    if (x.ok) setDry({ name: r.draft.name, note: x.note, items: x.items });
    else toast.error(x.error);
  }
  async function toggle(r: RuleView, on: boolean) {
    setBusyId(r.id);
    const x = await toggleRule(r.id, on);
    setBusyId(null);
    if (x.ok) toast.success(`"${r.draft.name}" is now ${on ? "on" : "off"}.`);
    else toast.error(x.error);
    router.refresh();
  }
  async function confirmDelete() {
    if (!del) return;
    const r = del;
    setBusyId(r.id);
    const x = await deleteRule(r.id);
    setBusyId(null);
    setDel(null);
    if (x.ok) toast.success(`Deleted "${r.draft.name}".`);
    else toast.error(x.error);
    router.refresh();
  }

  if (editing) {
    return (
      <RuleBuilder
        key={editing.id ?? "new"}
        initial={editing.draft}
        ruleId={editing.id}
        isAdmin={p.isAdmin}
        onDone={() => { toast.success("Rule saved."); setEditing(null); router.refresh(); }}
        onCancel={() => setEditing(null)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm">
        <ShieldCheck size={18} className="mt-0.5 shrink-0 text-success" />
        <p className="text-muted"><span className="font-medium text-fg">You stay in control.</span> By default a rule only suggests; nothing changes until you approve. Rules also wait a few hours before touching the same item again, and never raise a budget past the limit you set.</p>
      </div>

      {pendingRuns.length > 0 && <ApprovalInbox runs={pendingRuns} canEdit={p.canEdit} />}

      <Tabs label="Rules sections" value={tab} onChange={setTab} items={[
        { id: "rules", label: `Your rules (${p.rules.length})` },
        { id: "templates", label: "Templates" },
        { id: "history", label: `History (${past.length})` },
      ]} />

      {tab === "rules" && (
        p.rules.length === 0 ? (
          <EmptyState icon={Zap} title="No rules yet" description="Rules watch your campaigns every day and act for you. Start from a ready-made template; it takes about a minute."
            actions={p.canEdit ? <><Button onClick={() => setTab("templates")}><Sparkles size={14} />Browse templates</Button><Button variant="secondary" onClick={() => setEditing({ draft: p.templates[0]!.draft })}>Build your own</Button></> : undefined} />
        ) : (
          <div className="space-y-3">
            {p.canEdit && <div className="flex justify-end"><Button onClick={() => setEditing({ draft: p.templates[0]!.draft })}><Plus size={14} />New rule</Button></div>}
            {p.rules.map((r) => (
              <Card key={r.id} className={`space-y-3 p-4 transition-opacity ${r.isEnabled ? "" : "opacity-75"}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      {r.draft.name}
                      <Badge tone={r.draft.requireApproval ? "neutral" : "warning"}>{r.draft.requireApproval ? "Asks first" : "Acts automatically"}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted">{describeRule(r.draft)}</p>
                    <p className="mt-1 text-xs text-muted">Waits {r.draft.cooldownHours}h before touching the same item again.</p>
                  </div>
                  {p.canEdit && <Switch checked={r.isEnabled} label={`${r.draft.name} on or off`} disabled={busyId === r.id} onChange={(v) => void toggle(r, v)} />}
                </div>
                {p.canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" disabled={busyId === r.id} onClick={() => void preview(r)}><Play size={14} />{busyId === r.id ? "Checking…" : "What would happen?"}</Button>
                    <Button variant="ghost" onClick={() => setEditing({ id: r.id, draft: r.draft })}><Pencil size={14} />Edit</Button>
                    {p.isAdmin && <Button variant="ghost" className="text-danger" onClick={() => setDel(r)}><Trash2 size={14} />Delete</Button>}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )
      )}

      {tab === "templates" && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {p.templates.map((t) => (
            <Card key={t.key} className="flex flex-col gap-3 p-4 transition-shadow hover:shadow-md">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><Sparkles size={16} /></div>
              <div className="font-medium">{t.title}</div>
              <p className="flex-1 text-sm text-muted">{t.description}</p>
              {p.canEdit ? <Button variant="secondary" onClick={() => setEditing({ draft: t.draft })}>Use this template</Button> : <p className="text-xs text-muted">Marketer access needed.</p>}
            </Card>
          ))}
          {p.canEdit && (
            <button onClick={() => setEditing({ draft: p.templates[0]!.draft })} className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-4 text-sm text-muted transition-colors hover:border-accent hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              <Plus size={18} />Build your own from scratch
            </button>
          )}
        </div>
      )}

      {tab === "history" && <HistoryTable runs={past} />}

      <Dialog open={!!dry} onClose={() => setDry(null)} title={dry ? `What "${dry.name}" would do now` : ""} description={dry?.note} className="max-w-lg">
        {dry && (dry.items.length === 0 ? (
          <p className="text-sm text-muted">Nothing needs action today. Your campaigns are fine under this rule.</p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {dry.items.map((i, k) => (
              <li key={k} className="rounded-lg border border-border p-3 text-sm">
                <div className="font-medium">{i.name}</div>
                <div className="text-xs text-muted">{i.why}</div>
                <div className="mt-1"><Badge tone={i.action.startsWith("Would skip") ? "neutral" : "warning"}>{i.action}</Badge></div>
              </li>
            ))}
          </ul>
        ))}
        <div className="mt-4 flex justify-end"><Button variant="secondary" onClick={() => setDry(null)}>Close</Button></div>
      </Dialog>

      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={() => void confirmDelete()} danger confirmLabel="Delete rule"
        title={`Delete "${del?.draft.name ?? ""}"?`} description="Its history stays, but it will stop watching your campaigns. This cannot be undone." />
    </div>
  );
}
