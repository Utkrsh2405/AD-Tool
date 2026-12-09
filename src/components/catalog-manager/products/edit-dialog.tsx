"use client";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { ENUM_OPTIONS, type OverrideField } from "@/lib/catalog-manager/overrides/fields";
import { formatInr } from "@/lib/format";
import type { ProductRow } from "@/server/catalog-manager/products/types";
import { resetOverride, saveOverride } from "@/server/catalog-manager/products/actions";

type Scope = "none" | "all" | "META" | "GOOGLE";
const scopeOf = (v: unknown): Scope => {
  const pl = (v as { platforms?: string[] } | undefined)?.platforms;
  if (!pl) return "none";
  return pl.length === 0 || pl.length > 1 ? "all" : (pl[0] as Scope);
};

export function EditDialog({ row, onClose, onSaved }: { row: ProductRow; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(row.name);
  const [price, setPrice] = useState(String(row.price));
  const [avail, setAvail] = useState<string>(row.availability);
  const [gender, setGender] = useState(row.gender ?? "");
  const [scope, setScope] = useState<Scope>(scopeOf(row.overrides.EXCLUDE));
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const o = row.overrides;

  function reset(field: OverrideField, back: () => void) {
    start(async () => {
      const r = await resetOverride({ productId: row.id, field });
      if (!r.ok) { toast.error(r.error); return; }
      back();
      toast.success("Back to the store value");
      onSaved();
    });
  }

  function save() {
    setErr(null);
    const jobs: { field: OverrideField; value: unknown }[] = [];
    if (title.trim() !== row.name) jobs.push({ field: "TITLE", value: title.trim() === row.storeTitle ? undefined : title.trim() });
    const n = Number(price);
    if (n !== row.price) jobs.push({ field: "PRICE_OVERRIDE", value: n });
    if (avail !== row.availability) jobs.push({ field: "AVAILABILITY", value: avail });
    if (gender && gender !== (row.gender ?? "")) jobs.push({ field: "GENDER", value: gender });
    if (scope !== scopeOf(o.EXCLUDE) && scope !== "none") jobs.push({ field: "EXCLUDE", value: { platforms: scope === "all" ? [] : [scope] } });
    start(async () => {
      for (const j of jobs) {
        const r = j.value === undefined ? await resetOverride({ productId: row.id, field: j.field }) : await saveOverride({ productId: row.id, field: j.field, value: j.value });
        if (!r.ok) { setErr(r.error); return; }
      }
      if (scope === "none" && "EXCLUDE" in o) await resetOverride({ productId: row.id, field: "EXCLUDE" });
      toast.success(jobs.length || "EXCLUDE" in o ? "Saved. It will be used the next time products are sent to your ads." : "Nothing changed");
      onSaved();
      onClose();
    });
  }

  const chip = (field: OverrideField, store: string, back: () => void) => field in o && (
    <span className="ml-2 inline-flex items-center gap-2">
      <Badge tone="beta">Edited</Badge>
      <button type="button" onClick={() => reset(field, back)} disabled={pending} className="text-xs text-accent underline underline-offset-2 hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
        Reset to store value ({store})
      </button>
    </span>
  );

  return (
    <Dialog open onClose={onClose} title="Edit product" description="These changes are used when this product is sent to Meta and Google. Your Shopify store stays as it is.">
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="mt-4 space-y-3">
        <p className="truncate text-sm font-medium" title={row.storeTitle}>{row.storeTitle}</p>
        <label className="block text-sm">
          <span className="mb-1 block">Title{chip("TITLE", row.storeTitle, () => setTitle(row.storeTitle))}</span>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            <span className="mb-1 block">Price (INR){chip("PRICE_OVERRIDE", formatInr(row.storePrice), () => setPrice(String(row.storePrice)))}</span>
            <Input type="number" min={1} step="0.01" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block">Availability{chip("AVAILABILITY", row.storeAvailability, () => setAvail(row.storeAvailability))}</span>
            <Select value={avail} onChange={(e) => setAvail(e.target.value)}>
              {ENUM_OPTIONS.AVAILABILITY!.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </Select>
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            <span className="mb-1 block">Gender{chip("GENDER", "not set", () => setGender(""))}</span>
            <Select value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="">Not set</option>
              {ENUM_OPTIONS.GENDER!.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </Select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block">Show in ads{chip("EXCLUDE", "shown everywhere", () => setScope("none"))}</span>
            <Select value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
              <option value="none">Everywhere</option>
              <option value="META">Hide on Meta only</option>
              <option value="GOOGLE">Hide on Google only</option>
              <option value="all">Hide everywhere</option>
            </Select>
          </label>
        </div>
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
