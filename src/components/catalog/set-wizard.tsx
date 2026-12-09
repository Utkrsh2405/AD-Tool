"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { describeTree, validateTree, type RuleTree } from "@/lib/productsets";
import { createSet, pushNow, updateSet } from "@/server/productsets/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { RuleBuilder } from "./rule-builder";
import { PreviewPanel } from "./preview-panel";
import { TargetPicker } from "./target-picker";
import { defaultRule } from "./rule-row";
import type { CatalogOption, Suggestions, TargetInput, TemplateOption } from "./types";

export interface WizardInitial { id?: string; name: string; tree: RuleTree; targets: TargetInput[]; autoRefresh: boolean }

const STEPS = ["Pick rules", "Where to send", "Review"];

export function SetWizard({
  templates, catalogs, suggestions, initial, templateKey,
}: { templates: TemplateOption[]; catalogs: CatalogOption[]; suggestions: Suggestions; initial?: WizardInitial; templateKey?: string }) {
  const tpl = templates.find((t) => t.key === templateKey);
  const [step, setStep] = useState(0);
  const [name, setName] = useState(initial?.name ?? tpl?.name ?? "");
  const [tree, setTree] = useState<RuleTree>(initial?.tree ?? tpl?.tree ?? { op: "AND", rules: [defaultRule()] });
  const [targets, setTargets] = useState<TargetInput[]>(initial?.targets ?? []);
  const [autoRefresh, setAutoRefresh] = useState(initial?.autoRefresh ?? true);
  const [error, setError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  const valid = validateTree(tree);
  const editing = !!initial?.id;
  const removed = (initial?.targets ?? [])
    .filter((t) => !targets.some((x) => x.catalogId === t.catalogId))
    .map((t) => catalogs.find((c) => c.id === t.catalogId)?.name ?? "a catalog");

  const next = () => {
    if (step === 0 && !name.trim()) { toast.error("Give your set a name first."); return setError("Give your set a name first."); }
    if (step === 0 && !valid.ok) return setError(valid.error);
    setError(null);
    setStep((s) => s + 1);
  };

  const save = (push: boolean) => start(async () => {
    setError(null);
    const payload = { name, ruleTree: tree, targets, autoRefresh };
    setSaved(false);
    const existing = initial?.id ?? createdId;
    // After the first successful create we always update, so a retry can never make a duplicate set.
    const r = existing ? await updateSet(existing, payload) : await createSet(payload);
    if (!r.ok) { toast.error(r.error); return setError(r.error); }
    const id = existing ?? (("id" in r && typeof r.id === "string") ? r.id : "");
    if (!existing) setCreatedId(id);
    if (push && targets.length > 0) {
      const p = await pushNow(id); // already queued by save; a failure here must not block the redirect
      if (!p.ok) { setError(p.error); toast.error(p.error); }
    }
    toast.success(editing ? "Product set saved." : push && targets.length ? "Product set created and sending to your ad platforms." : "Product set created.");
    if (editing) {
      setSaved(true);
      setStep(0);
      router.refresh();
      return;
    }
    router.push(`/catalog/${id}`);
    router.refresh();
  });

  return (
    <div className="space-y-5">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined}>
            <button type="button" onClick={() => i < step && setStep(i)} className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors", i === step ? "bg-accent text-accentFg" : i < step ? "bg-surface2 hover:bg-border" : "text-muted")}>
              {i < step ? <Check size={13} /> : <span>{i + 1}.</span>} {s}
            </button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="space-y-4">
          <label className="block space-y-1 text-sm font-medium">Name
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Bestsellers in stock" maxLength={80} />
          </label>
          {!editing && (
            <label className="block space-y-1 text-sm font-medium">Start from a template
              <Select
                className="font-normal"
                defaultValue={tpl?.key ?? ""}
                onChange={(e) => {
                  const t = templates.find((x) => x.key === e.target.value);
                  if (t) { setTree(t.tree); if (!name) setName(t.name); } else setTree({ op: "AND", rules: [defaultRule()] });
                }}
              >
                <option value="">Start blank</option>
                {templates.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
              </Select>
            </label>
          )}
          <RuleBuilder value={tree} onChange={setTree} suggestions={suggestions} />
          <PreviewPanel tree={tree} />
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <TargetPicker catalogs={catalogs} value={targets} onChange={setTargets} setName={name} suggestedValue={tpl?.suggestedGoogleLabel} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[hsl(var(--accent))]" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} />
            <span>Keep this set up to date automatically<br /><span className="text-muted">When stock changes in Shopify, products that sell out leave the set.</span></span>
          </label>
        </div>
      )}

      {step === 2 && (
        <Card className="space-y-2 text-sm">
          <h2 className="text-base font-semibold">{name}</h2>
          <p className="text-muted">{valid.ok ? describeTree(valid.tree) : ""}</p>
          <p>Sending to: {targets.length === 0 ? "nowhere yet (you can do it later)" : targets.map((t) => catalogs.find((c) => c.id === t.catalogId)?.name).filter(Boolean).join(", ")}</p>
          {targets.filter((t) => t.googleCustomLabel).map((t) => (
            <p key={t.catalogId} className="text-muted">Google label: <code>{t.googleCustomLabel} = {t.googleLabelValue}</code></p>
          ))}
          {removed.length > 0 && (
            <p role="alert" className="rounded-lg border border-danger p-2 text-danger">
              Saving will remove this set from: {removed.join(", ")}. Ads using it there may stop delivering.
            </p>
          )}
          <p>{autoRefresh ? "Updates automatically when stock changes." : "Updates only when you push."}</p>
        </Card>
      )}

      {saved && <p role="status" className="text-sm text-success">Saved. Sending to your ad platforms now; this takes a minute.</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <div className="flex flex-wrap gap-2">
        {step > 0 && <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>Back</Button>}
        {step < 2 ? (
          <Button type="button" onClick={next}>Next</Button>
        ) : (
          <>
            <Button type="button" disabled={pending} onClick={() => save(true)}>{pending ? "Saving…" : targets.length ? "Save & push" : "Save"}</Button>
            {targets.length > 0 && <Button type="button" variant="secondary" disabled={pending} onClick={() => save(false)}>Save only</Button>}
          </>
        )}
      </div>
    </div>
  );
}
