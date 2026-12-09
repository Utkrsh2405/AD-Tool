"use client";
import { useState } from "react";
import type { Platform, SpendCategory } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Select } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import {
  createCategoryRuleAction,
  deleteCategoryRuleAction,
  moveCategoryRuleAction,
  toggleCategoryRuleAction,
} from "@/server/settings/categories";
import { CAT_LABEL } from "./cat-labels";
import { useRun } from "./use-run";

export interface CatRuleRow {
  id: string;
  pattern: string;
  isRegex: boolean;
  category: SpendCategory;
  platform: Platform | null;
  isEnabled: boolean;
}
const CATS: SpendCategory[] = ["PERFORMANCE", "BRANDING", "RETENTION"];

export function CategoryRules({ rules, canEdit }: { rules: CatRuleRow[]; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [del, setDel] = useState<CatRuleRow | null>(null);
  const [pattern, setPattern] = useState("");
  const [isRegex, setIsRegex] = useState(false);
  const [category, setCategory] = useState<SpendCategory>("BRANDING");
  const [platform, setPlatform] = useState<Platform | "">("");

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        <strong className="text-fg">Performance vs Branding:</strong> performance ads chase direct sales, branding ads build awareness, retention
        ads target existing customers. We read campaign names top to bottom and use the first rule that matches. Performance ROAS only counts
        performance spend.
      </p>
      <ul className="space-y-2">
        {rules.map((r, i) => (
          <li key={r.id} className={`flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-opacity ${r.isEnabled ? "" : "opacity-70"}`}>
            <span className="w-5 text-center text-xs text-muted" aria-label={`Priority ${i + 1}`}>{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                Name {r.isRegex ? "matches" : "contains"} <code className="rounded bg-surface2 px-1">{r.pattern}</code>
              </p>
              <p className="text-xs text-muted">{r.platform ?? "All platforms"}</p>
            </div>
            <Badge tone={r.category === "PERFORMANCE" ? "success" : "neutral"}>{CAT_LABEL[r.category]}</Badge>
            {canEdit && (
              <div className="flex items-center gap-1">
                <Button variant="ghost" className="!px-2" aria-label="Move up" disabled={pending || i === 0} onClick={() => run(() => moveCategoryRuleAction(r.id, "up"))}><ArrowUp size={14} /></Button>
                <Button variant="ghost" className="!px-2" aria-label="Move down" disabled={pending || i === rules.length - 1} onClick={() => run(() => moveCategoryRuleAction(r.id, "down"))}><ArrowDown size={14} /></Button>
                <Button variant="ghost" className="!px-2 text-danger" aria-label={`Delete rule ${r.pattern}`} disabled={pending} onClick={() => setDel(r)}><Trash2 size={14} /></Button>
                <Switch checked={r.isEnabled} disabled={pending} label={`Rule ${r.pattern} on or off`} onChange={(on) => run(() => toggleCategoryRuleAction(r.id, on))} />
              </div>
            )}
          </li>
        ))}
        {rules.length === 0 && <li className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">No bucket rules yet. Add one below, or set buckets campaign by campaign.</li>}
      </ul>
      {canEdit && (
        <Card className="space-y-3">
          <h3 className="text-sm font-semibold">Add a bucket rule</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="space-y-1 text-sm sm:col-span-2">
              <span className="text-muted">Campaign name contains</span>
              <Input value={pattern} maxLength={200} onChange={(e) => setPattern(e.target.value)} placeholder="e.g. awareness" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">Put in bucket</span>
              <Select value={category} onChange={(e) => setCategory(e.target.value as SpendCategory)}>
                {CATS.map((c) => (
                  <option key={c} value={c}>
                    {CAT_LABEL[c]}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">Platform</span>
              <Select value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "")}>
                <option value="">All</option>
                <option value="META">Meta</option>
                <option value="GOOGLE">Google</option>
              </Select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isRegex} onChange={(e) => setIsRegex(e.target.checked)} /> Advanced: treat as a regex pattern
          </label>
          <Button
            disabled={pending || !pattern.trim()}
            onClick={() => run(() => createCategoryRuleAction({ pattern, isRegex, category, platform: platform || null }), () => setPattern(""))}
          >
            {pending ? "Adding…" : "Add rule"}
          </Button>
        </Card>
      )}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} danger confirmLabel="Delete" title="Delete this rule?" description="Campaigns it matched will be sorted again by the remaining rules."
        onConfirm={() => { if (del) run(() => deleteCategoryRuleAction(del.id)); setDel(null); }} />
    </div>
  );
}
