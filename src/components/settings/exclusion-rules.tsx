"use client";
import { useEffect, useState } from "react";
import type { ExclusionField, ExclusionOp } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Select } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { Eye, Trash2 } from "lucide-react";
import { formatInr } from "@/lib/format";
import { createRuleAction, deleteRuleAction, previewRuleAction, toggleRuleAction } from "@/server/settings/exclusions";
import { useRun } from "./use-run";

export interface RuleRow {
  id: string;
  name: string;
  field: ExclusionField;
  op: ExclusionOp;
  value: string | null;
  isGlobal: boolean;
  isEnabled: boolean;
  isSystemDefault: boolean;
  viewCount: number;
}
export interface ViewOpt {
  id: string;
  name: string;
}

type UserField = Exclude<ExclusionField, "IS_TEST" | "IS_DRAFT" | "IS_CANCELLED">;
const FIELD_LABEL: Record<ExclusionField, string> = {
  ORDER_NOTE: "Order note",
  ORDER_TAG: "Order tag",
  SALES_CHANNEL: "Sales channel",
  DISCOUNT_CODE: "Discount code",
  PAYMENT_GATEWAY: "Payment gateway",
  PAYMENT_MODE: "Payment mode",
  CUSTOMER_TAG: "Customer tag",
  SKU: "SKU",
  IS_TEST: "Test orders",
  IS_DRAFT: "Draft orders",
  IS_CANCELLED: "Cancelled orders",
};
const FIELDS: { v: UserField; label: string; ops: ExclusionOp[] }[] = [
  { v: "ORDER_NOTE", label: "Order note contains…", ops: ["CONTAINS", "REGEX"] },
  { v: "ORDER_TAG", label: "Order tag is…", ops: ["EQUALS", "CONTAINS"] },
  { v: "SALES_CHANNEL", label: "Sales channel is…", ops: ["EQUALS", "CONTAINS"] },
  { v: "DISCOUNT_CODE", label: "Discount code contains…", ops: ["CONTAINS", "STARTS_WITH", "EQUALS"] },
  { v: "PAYMENT_GATEWAY", label: "Payment gateway is…", ops: ["EQUALS", "CONTAINS"] },
  { v: "CUSTOMER_TAG", label: "Customer tag is…", ops: ["EQUALS", "CONTAINS"] },
  { v: "SKU", label: "SKU contains…", ops: ["CONTAINS", "STARTS_WITH", "EQUALS"] },
];
const OP_LABEL: Record<ExclusionOp, string> = {
  CONTAINS: "contains",
  EQUALS: "is exactly",
  STARTS_WITH: "starts with",
  REGEX: "matches pattern",
  IS_TRUE: "is set",
};

interface Preview {
  matchedOrders: number;
  matchedNetSales: number;
  sample: { name: string; note: string | null }[];
}

export function ExclusionRules({ rules, views, canEdit }: { rules: RuleRow[]; views: ViewOpt[]; canEdit: boolean }) {
  const { pending, run, start } = useRun();
  const [confirm, setConfirm] = useState<{ title: string; body: string; label: string; go: () => void } | null>(null);
  const [field, setField] = useState<UserField>("ORDER_NOTE");
  const [op, setOp] = useState<ExclusionOp>("CONTAINS");
  const [value, setValue] = useState("");
  const [isGlobal, setIsGlobal] = useState(true);
  const [viewIds, setViewIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(false);

  const ops = FIELDS.find((f) => f.v === field)?.ops ?? ["CONTAINS"];
  const input = { field, op, value, isGlobal, viewIds };
  const inputKey = JSON.stringify(input);

  // Live preview of how many orders this rule would leave out (debounced).
  useEffect(() => {
    if (!value.trim()) { setPreview(null); return; }
    let stale = false;
    setChecking(true);
    const t = setTimeout(async () => {
      const r = await previewRuleAction(JSON.parse(inputKey) as typeof input);
      if (stale) return;
      setChecking(false);
      if (r.ok) setPreview(r); else { setPreview(null); toast.error(r.message); }
    }, 600);
    return () => { stale = true; clearTimeout(t); setChecking(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey]);

  return (
    <div className="space-y-4">
      <ul className="space-y-2">
        {rules.map((r) => (
          <li key={r.id} className={`flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-opacity ${r.isEnabled ? "" : "opacity-70"}`}>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {r.isSystemDefault ? r.name : `${FIELD_LABEL[r.field]} ${OP_LABEL[r.op]} "${r.value ?? ""}"`}
              </p>
              <p className="text-xs text-muted">
                {r.isGlobal ? "Everywhere" : `Only ${r.viewCount} dashboard${r.viewCount === 1 ? "" : "s"}`}
              </p>
            </div>
            {r.isSystemDefault && <Badge>Built-in</Badge>}
            {canEdit && !r.isSystemDefault && (
              <Button variant="ghost" className="!px-2 text-danger" disabled={pending} aria-label={`Delete ${r.name}`}
                onClick={() => setConfirm({ title: "Delete this rule?", body: "Matching orders will count in your sales again.", label: "Delete", go: () => run(() => deleteRuleAction(r.id)) })}>
                <Trash2 size={14} />
              </Button>
            )}
            {canEdit ? (
              <Switch checked={r.isEnabled} disabled={pending} label={`${r.name} on or off`}
                onChange={(on) => {
                  const go = () => run(() => toggleRuleAction(r.id, on));
                  if (r.isSystemDefault && !on) setConfirm({ title: "Turn this off?", body: "These orders will count in your sales and ROAS, which may inflate your numbers.", label: "Turn off", go });
                  else go();
                }} />
            ) : <Badge tone={r.isEnabled ? "success" : "neutral"}>{r.isEnabled ? "On" : "Off"}</Badge>}
          </li>
        ))}
      </ul>

      {canEdit ? (
        <Card className="space-y-3">
          <h3 className="text-sm font-semibold">Add a rule</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-sm">
              <span className="text-muted">Leave out orders where</span>
              <Select
                
                value={field}
                onChange={(e) => {
                  const f = e.target.value as UserField;
                  setField(f);
                  setOp(FIELDS.find((x) => x.v === f)?.ops[0] ?? "CONTAINS");
                  setPreview(null);
                }}
              >
                {FIELDS.map((f) => (
                  <option key={f.v} value={f.v}>
                    {f.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">How to match</span>
              <Select
                
                value={op}
                onChange={(e) => {
                  setOp(e.target.value as ExclusionOp);
                  setPreview(null);
                }}
              >
                {ops.map((o) => (
                  <option key={o} value={o}>
                    {OP_LABEL[o]}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">Value</span>
              <Input
                value={value}
                maxLength={200}
                onChange={(e) => {
                  setValue(e.target.value);
                  setPreview(null);
                }}
                placeholder="e.g. internal"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isGlobal} onChange={(e) => setIsGlobal(e.target.checked)} />
            Apply everywhere (all dashboards)
          </label>
          {!isGlobal && (
            <fieldset className="space-y-1 text-sm">
              <legend className="text-muted">Only these dashboards</legend>
              {views.length === 0 && <p className="text-xs text-muted">No dashboards yet.</p>}
              {views.map((v) => (
                <label key={v.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={viewIds.includes(v.id)}
                    onChange={(e) => setViewIds((s) => (e.target.checked ? [...s, v.id] : s.filter((x) => x !== v.id)))}
                  />
                  {v.name}
                </label>
              ))}
            </fieldset>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={pending || !value.trim()}
              onClick={() =>
                run(() => createRuleAction(input), () => {
                  setValue("");
                  setPreview(null);
                })
              }
            >
              {pending ? "Saving…" : "Save rule"}
            </Button>
          </div>
          {checking && <div className="h-16 animate-pulse rounded-lg bg-surface2" aria-hidden />}
          {!checking && preview && (
            <div className="rounded-lg border border-border bg-surface2 p-3 text-sm" aria-live="polite">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted"><Eye size={12} />Preview before you save</p>
              <p className="font-medium">
                Would leave out {preview.matchedOrders.toLocaleString("en-IN")} order{preview.matchedOrders === 1 ? "" : "s"} worth{" "}
                {formatInr(preview.matchedNetSales, { compact: true })} in the last 90 days.
              </p>
              {preview.sample.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-muted">
                  {preview.sample.slice(0, 5).map((s) => (
                    <li key={s.name}>
                      {s.name}
                      {s.note ? ` — "${s.note}"` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      ) : (
        <p className="text-sm text-muted">Only admins can change these rules.</p>
      )}
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.title ?? ""} description={confirm?.body} confirmLabel={confirm?.label} danger
        onConfirm={() => { confirm?.go(); setConfirm(null); }} />
    </div>
  );
}
