"use client";
import { useState } from "react";
import { FIELD_META, type Cmp, type Rule, type RuleField } from "@/lib/productsets";
import { Button } from "@/components/ui/button";
import { DraftInput, Select } from "./fields";
import type { Suggestions } from "./types";

const CMP_LABEL: Record<Cmp, string> = {
  "=": "is", "!=": "is not", ">": "is more than", ">=": "is at least", "<": "is less than", "<=": "is at most",
  contains: "contains", not_contains: "does not contain", in: "is any of", not_in: "is none of", has: "includes", not_has: "does not include",
};

const LIST_FOR: Partial<Record<RuleField, keyof Suggestions>> = {
  tag: "tags", collection: "collections", product_type: "productTypes", vendor: "vendors",
};

const parseList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const sameList = (a: string, b: string) => parseList(a).join(",") === parseList(b).join(",");
const parseNum = (s: string) => Number(s.replace(/[,₹%\s]/g, ""));
const sameNum = (a: string, b: string) => parseNum(a) === parseNum(b);
const UNIT: Partial<Record<RuleField, string>> = {
  price: "₹", compare_at_price: "₹", in_stock_pct: "%", discount_pct: "%",
};

export function defaultRule(field: RuleField = "in_stock_pct"): Rule {
  const meta = FIELD_META.find((f) => f.field === field);
  const cmp = meta?.cmps[0] ?? "=";
  const value = meta?.kind === "number" ? 0 : meta?.kind === "bool" ? true : "";
  return { field, cmp, value };
}

function NumberValue({ rule, unit, onChange }: { rule: Rule; unit?: string; onChange: (r: Rule) => void }) {
  const [bad, setBad] = useState(false);
  return (
    <span className="inline-flex flex-col">
      <span className="inline-flex items-center gap-1">
        {unit === "₹" && <span className="text-sm text-muted">₹</span>}
        <DraftInput
          aria-label="Value" inputMode="decimal" className="w-28" equal={sameNum} aria-invalid={bad || undefined}
          value={String(rule.value)}
          onCommit={(v) => {
            const n = parseNum(v);
            const ok = v.trim() !== "" && Number.isFinite(n);
            setBad(!ok);
            if (ok) onChange({ ...rule, value: n });
          }}
        />
        {unit === "%" && <span className="text-sm text-muted">%</span>}
      </span>
      {bad && <span role="alert" className="text-xs text-danger">Enter a number, like 1500</span>}
    </span>
  );
}

export function RuleRow({
  rule, onChange, onRemove, suggestions, id,
}: { rule: Rule; onChange: (r: Rule) => void; onRemove: () => void; suggestions: Suggestions; id: string }) {
  const meta = FIELD_META.find((f) => f.field === rule.field) ?? FIELD_META[0]!;
  const listKey = LIST_FOR[rule.field];
  const isMulti = rule.cmp === "in" || rule.cmp === "not_in";
  const listId = `${id}-list`;

  const valueInput = () => {
    if (meta.kind === "bool")
      return (
        <Select aria-label="Value" value={String(rule.value)} onChange={(e) => onChange({ ...rule, value: e.target.value === "true" })}>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </Select>
      );
    if (meta.kind === "number")
      return (
        <NumberValue rule={rule} unit={UNIT[rule.field]} onChange={onChange} />
      );
    const strVal = Array.isArray(rule.value) ? rule.value.join(", ") : String(rule.value);
    return (
      <>
        <DraftInput
          aria-label="Value" list={listKey ? listId : undefined} className="min-w-[10rem] flex-1"
          placeholder={isMulti ? "Separate with commas" : "Type a value"}
          equal={isMulti ? sameList : undefined}
          value={strVal}
          onCommit={(v) => onChange({ ...rule, value: isMulti ? parseList(v) : v })}
        />
        {listKey && (
          <datalist id={listId}>
            {suggestions[listKey].map((s) => <option key={s} value={s} />)}
          </datalist>
        )}
      </>
    );
  };

  const changeField = (field: RuleField) => onChange(defaultRule(field));
  const changeCmp = (cmp: Cmp) => {
    const nowMulti = cmp === "in" || cmp === "not_in";
    let value = rule.value;
    if (nowMulti && !Array.isArray(value)) value = value === "" ? [] : [String(value)];
    if (!nowMulti && Array.isArray(value)) value = value.join(", ");
    onChange({ ...rule, cmp, value });
  };

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Rule">
      <Select aria-label="What to check" value={rule.field} onChange={(e) => changeField(e.target.value as RuleField)}>
        {FIELD_META.map((f) => <option key={f.field} value={f.field}>{f.label}</option>)}
      </Select>
      <Select aria-label="Condition" value={rule.cmp} onChange={(e) => changeCmp(e.target.value as Cmp)}>
        {meta.cmps.map((c) => <option key={c} value={c}>{CMP_LABEL[c]}</option>)}
      </Select>
      {valueInput()}
      <Button type="button" variant="ghost" onClick={onRemove} aria-label={`Remove rule: ${meta.label} ${CMP_LABEL[rule.cmp]} ${Array.isArray(rule.value) ? rule.value.join(", ") : String(rule.value)}`} className="px-2">✕</Button>
      {meta.hint && <p className="w-full text-xs text-muted">{meta.hint}</p>}
    </div>
  );
}
