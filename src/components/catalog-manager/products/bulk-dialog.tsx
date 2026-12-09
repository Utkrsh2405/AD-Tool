"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { ENUM_OPTIONS, FIELD_LABEL, OVERRIDE_FIELDS, type OverrideField } from "@/lib/catalog-manager/overrides/fields";
import { applyBulk, previewBulk, type BulkPreviewRow } from "@/server/catalog-manager/products/actions";

const FIELDS = OVERRIDE_FIELDS.filter((f) => f !== "EXCLUDE");
type Op = "set" | "prefix" | "suffix" | "find_replace" | "percent";
const OP_LABEL: Record<Op, string> = { set: "Set to", prefix: "Add to the start", suffix: "Add to the end", find_replace: "Find and replace", percent: "Change by percent" };

export function BulkDialog({ open, ids, onClose, onDone }: { open: boolean; ids: string[]; onClose: () => void; onDone: () => void }) {
  const [field, setField] = useState<OverrideField>("TITLE");
  const [op, setOp] = useState<Op>("prefix");
  const [value, setValue] = useState("");
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [preview, setPreview] = useState<{ rows: BulkPreviewRow[]; changes: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const isPrice = field === "PRICE_OVERRIDE";
  const enumOpts = ENUM_OPTIONS[field];
  const ops: Op[] = isPrice ? ["set", "percent"] : enumOpts || field === "IMAGE_URL" ? ["set"] : ["set", "prefix", "suffix", "find_replace"];
  const curOp: Op = ops.includes(op) ? op : ops[0];

  function transform() {
    if (curOp === "find_replace") return { kind: "find_replace" as const, find, replace };
    if (curOp === "percent") return { kind: "percent" as const, value: Number(value) };
    if (curOp === "set") return { kind: "set" as const, value: isPrice ? Number(value) : value };
    return { kind: curOp, value };
  }
  const payload = () => ({ ids, field, transform: transform() });
  const clear = () => { setPreview(null); setErr(null); };

  function runPreview() {
    setErr(null);
    start(async () => {
      const r = await previewBulk(payload());
      if (!r.ok) { setErr(r.error); setPreview(null); return; }
      setPreview({ rows: r.rows, changes: r.changes });
    });
  }
  function confirm() {
    start(async () => {
      const r = await applyBulk(payload());
      if (!r.ok) { setErr(r.error); return; }
      toast.success(`Updated ${r.changed} product${r.changed === 1 ? "" : "s"}${r.skipped ? `, ${r.skipped} left as they were` : ""}. Used when products are next sent to your ads.`);
      setPreview(null);
      onDone();
      onClose();
    });
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Edit ${ids.length} product${ids.length === 1 ? "" : "s"}`} description="Check the preview first. These are edits for your ads only; Shopify is not changed." className="max-w-2xl">
      <div className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block">What to change</span>
            <Select value={field} onChange={(e) => { setField(e.target.value as OverrideField); setValue(""); clear(); }}>
              {FIELDS.map((f) => <option key={f} value={f}>{FIELD_LABEL[f]}</option>)}
            </Select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block">How</span>
            <Select value={curOp} onChange={(e) => { setOp(e.target.value as Op); clear(); }}>
              {ops.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
            </Select>
          </label>
        </div>
        {curOp === "find_replace" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm"><span className="mb-1 block">Find</span><Input value={find} onChange={(e) => { setFind(e.target.value); clear(); }} maxLength={100} /></label>
            <label className="block text-sm"><span className="mb-1 block">Replace with</span><Input value={replace} onChange={(e) => { setReplace(e.target.value); clear(); }} maxLength={100} /></label>
          </div>
        ) : enumOpts ? (
          <label className="block text-sm">
            <span className="mb-1 block">Value</span>
            <Select value={value} onChange={(e) => { setValue(e.target.value); clear(); }}>
              <option value="">Choose one</option>
              {enumOpts.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </Select>
          </label>
        ) : (
          <label className="block text-sm">
            <span className="mb-1 block">{curOp === "percent" ? "Percent (use a minus sign to reduce)" : "Value"}</span>
            <Input value={value} type={isPrice ? "number" : "text"} step="any" onChange={(e) => { setValue(e.target.value); clear(); }} maxLength={5000} />
          </label>
        )}
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        {preview && (
          <div className="max-h-64 overflow-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Preview of changes</caption>
              <thead className="sticky top-0 bg-surface2 text-xs text-muted"><tr><th scope="col" className="px-3 py-2">Product</th><th scope="col" className="px-3 py-2">Now</th><th scope="col" className="px-3 py-2">After</th></tr></thead>
              <tbody className="divide-y divide-border">
                {preview.rows.map((r) => (
                  <tr key={r.id} className={r.skip ? "text-muted" : ""}>
                    <td className="max-w-[10rem] truncate px-3 py-1.5" title={r.name}>{r.name}</td>
                    <td className="max-w-[10rem] truncate px-3 py-1.5" title={r.before}>{r.before}</td>
                    <td className="max-w-[12rem] truncate px-3 py-1.5" title={r.error ?? r.after}>{r.error ? r.error : r.skip ? "No change" : <strong className="font-medium text-fg">{r.after}</strong>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {preview && <p className="text-sm text-muted">{preview.changes} of {ids.length} product{ids.length === 1 ? "" : "s"} would change.</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="button" variant="secondary" onClick={runPreview} disabled={pending || ids.length === 0}>{pending && !preview ? "Checking..." : "Preview"}</Button>
          <Button type="button" onClick={confirm} disabled={pending || !preview || preview.changes === 0}>Apply to {preview?.changes ?? 0}</Button>
        </div>
      </div>
    </Dialog>
  );
}
