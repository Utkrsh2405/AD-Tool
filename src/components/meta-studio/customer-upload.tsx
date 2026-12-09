"use client";
import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { CsvDropzone, Field, PreviewConfirm, type CsvResult } from "@/components/studio";
import { formatNumberIndian } from "@/lib/format";
import type { CustomerListRow, MetaCustomerSchemaKey } from "@/lib/studio/meta-contract";
import { beginCustomerUpload, listAudiences, previewSegment, sendCustomerChunk, sendSegmentUpload, type SegmentPreview } from "@/server/meta-studio/audiences";
import { guessColumnMap, rowIsUsable } from "@/server/meta-studio/segments";
import type { SegmentFilters } from "@/server/meta-studio/types";
import { useLoad } from "./use-load";

const CHUNK = 3000;
const MAP_FIELDS: { key: MetaCustomerSchemaKey; label: string }[] = [
  { key: "EMAIL", label: "Email" }, { key: "PHONE", label: "Phone" }, { key: "FN", label: "First name" }, { key: "LN", label: "Last name" },
  { key: "CT", label: "City" }, { key: "ST", label: "State" }, { key: "ZIP", label: "PIN code" },
];
const STATES = ["Maharashtra", "Karnataka", "Delhi", "Tamil Nadu", "Gujarat", "Uttar Pradesh", "West Bengal", "Telangana", "Rajasthan", "Kerala", "Punjab", "Haryana"];

function toRows(csv: CsvResult, map: Partial<Record<MetaCustomerSchemaKey, string>>): CustomerListRow[] {
  return csv.rows.map((r) => {
    const out: CustomerListRow = {};
    for (const f of MAP_FIELDS) { const col = map[f.key]; if (col && r[col]) out[f.key] = r[col]; }
    if (map.COUNTRY === undefined) out.COUNTRY = "IN";
    return out;
  });
}

export function CustomerUpload({ accountId, simulated, onDone }: { accountId: string; simulated: boolean; onDone: () => void }) {
  const [source, setSource] = useState<"CSV" | "SEGMENT">("CSV");
  const [name, setName] = useState("");
  const [target, setTarget] = useState("NEW"); // NEW or def id
  const [replace, setReplace] = useState(false);
  const [consent, setConsent] = useState(false);
  const [csv, setCsv] = useState<CsvResult | null>(null);
  const [map, setMap] = useState<Partial<Record<MetaCustomerSchemaKey, string>>>({});
  const [filters, setFilters] = useState<SegmentFilters>({ payment: "ANY" });
  const [seg, setSeg] = useState<SegmentPreview | null>(null);
  const [segBusy, setSegBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const existing = useLoad(() => listAudiences(accountId), [accountId]);
  const lists = (existing.data?.rows ?? []).filter((r) => r.kind === "CUSTOMER_LIST" && r.defId);

  const rows = useMemo(() => (csv ? toRows(csv, map) : []), [csv, map]);
  const counts = useMemo(() => {
    let usable = 0;
    for (const r of rows) if (rowIsUsable(r)) usable++;
    return { total: rows.length, usable };
  }, [rows]);

  function onParsed(r: CsvResult | null) {
    setCsv(r); setError(null);
    setMap(r ? guessColumnMap(r.headers) : {});
  }
  async function countSegment() {
    setSegBusy(true); setError(null);
    const r = await previewSegment(accountId, filters);
    setSegBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setSeg(r.data);
  }

  const total = source === "CSV" ? counts.total : seg?.count ?? 0;
  const usable = source === "CSV" ? counts.usable : seg?.count ?? 0;
  const nameOk = target !== "NEW" || name.trim().length >= 2;
  const canReview = consent && nameOk && usable > 0 && (source === "CSV" ? !!(map.EMAIL || map.PHONE) : !!seg);
  const quality = total === 0 ? "" : usable / total >= 0.8 ? "Great list. Most rows have a usable email or phone." : usable / total >= 0.5 ? "Fair list. Some rows have no email or phone and will be skipped." : "Many rows have no usable email or phone. Check the column choices above.";

  async function run() {
    setBusy(true); setError(null); setPct(2);
    const b = await beginCustomerUpload(accountId, {
      name: name.trim() || lists.find((l) => l.defId === target)?.name || "Customers",
      source, rowsTotal: Math.max(1, total), replace: target !== "NEW" && replace, existingDefId: target === "NEW" ? undefined : target, consent: true as const,
      filters: source === "SEGMENT" ? filters : undefined,
    });
    if (!b.ok) { setBusy(false); setError(b.error); toast.error(b.error); return; }
    if (source === "SEGMENT") {
      const s = await sendSegmentUpload(accountId, { uploadId: b.data.uploadId, filters });
      setBusy(false);
      if (!s.ok) { setError(s.error); toast.error(s.error); return; }
      finish(`Done. About ${formatNumberIndian(s.data.matched)} people matched.`);
      return;
    }
    for (let i = 0; i < rows.length; i += CHUNK) {
      const last = i + CHUNK >= rows.length;
      const r = await sendCustomerChunk(accountId, { uploadId: b.data.uploadId, rows: rows.slice(i, i + CHUNK) as Record<string, string>[], last, chunkIndex: i / CHUNK });
      if (!r.ok) { setBusy(false); setError(r.error); toast.error(r.error); return; }
      setPct(Math.min(98, Math.round(((i + CHUNK) / rows.length) * 100)));
    }
    setBusy(false);
    finish(simulated ? "Done. Your audience is ready (simulated)." : "Sent to Meta. It usually takes a few minutes to an hour to finish matching.");
  }
  function finish(msg: string) {
    setOpen(false); setPct(100); toast.success(msg);
    setCsv(null); setSeg(null); setName(""); setConsent(false); setMap({});
    onDone();
  }

  const setF = (p: Partial<SegmentFilters>) => { setFilters((f) => ({ ...f, ...p })); setSeg(null); };

  return (
    <Card className="space-y-5 p-4 sm:p-5">
      <div>
        <h3 className="text-base font-semibold">Your existing customers</h3>
        <p className="text-sm text-muted">Meta matches your customers to their accounts so you can show them ads, or find people like them. Email and phone are scrambled (hashed) before they leave AdPilot and we never save them.</p>
      </div>

      <div role="radiogroup" aria-label="Where are your customers?" className="grid gap-2 sm:grid-cols-2">
        {([["CSV", "Upload a file", "A CSV exported from Shopify, Excel or your CRM."], ["SEGMENT", "From your Shopify customers", simulated ? "Pick a group like repeat buyers or high spenders." : "Preview a group. Sending needs a CSV (see note)."]] as const).map(([v, t, d]) => (
          <button key={v} type="button" role="radio" aria-checked={source === v} onClick={() => { setSource(v); setError(null); }}
            className={`rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${source === v ? "border-accent bg-accent/5" : "border-border hover:bg-surface2"}`}>
            <span className="block font-medium">{t}</span><span className="block text-xs text-muted">{d}</span>
          </button>
        ))}
      </div>

      {source === "CSV" ? (
        <div className="space-y-4">
          <CsvDropzone onParsed={onParsed} isRowValid={(r) => rowIsUsable({ EMAIL: r[map.EMAIL ?? ""] ?? r.email ?? r.Email, PHONE: r[map.PHONE ?? ""] ?? r.phone ?? r.Phone })} />
          {csv && (
            <div className="space-y-3">
              <p className="text-sm font-medium">Which column is which?</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {MAP_FIELDS.map((f) => (
                  <Field key={f.key} label={f.label} htmlFor={`map-${f.key}`}>
                    <Select id={`map-${f.key}`} value={map[f.key] ?? ""} onChange={(e) => setMap((m) => ({ ...m, [f.key]: e.target.value || undefined }))}>
                      <option value="">Not in my file</option>
                      {csv.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                    </Select>
                  </Field>
                ))}
              </div>
              {!(map.EMAIL || map.PHONE) && <p role="alert" className="text-sm text-danger">Choose at least the Email or the Phone column.</p>}
              <p className="text-sm"><Badge tone={counts.usable > 0 ? "success" : "danger"}>{formatNumberIndian(counts.usable)} usable</Badge> of {formatNumberIndian(counts.total)} rows. <span className="text-muted">{quality}</span></p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {!simulated && <p role="note" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">AdPilot only keeps scrambled customer details from Shopify, which Meta cannot match. You can still see how big a group is here. To send it to Meta, export the group from Shopify as a CSV and use the upload option.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={!!filters.repeatBuyers} onChange={(e) => setF({ repeatBuyers: e.target.checked })} /> Repeat buyers (2 or more orders)</label>
            <Field label="Spent at least (Rs)" htmlFor="seg-spent" optional><Input id="seg-spent" inputMode="numeric" value={filters.minSpentInr ?? ""} onChange={(e) => setF({ minSpentInr: e.target.value ? Number(e.target.value.replace(/\D/g, "")) : undefined })} placeholder="e.g. 5000" /></Field>
            <Field label="How they paid" htmlFor="seg-pay"><Select id="seg-pay" value={filters.payment ?? "ANY"} onChange={(e) => setF({ payment: e.target.value as SegmentFilters["payment"] })}><option value="ANY">Any way</option><option value="COD">Cash on delivery</option><option value="PREPAID">Paid online</option></Select></Field>
            <Field label="Last ordered within" htmlFor="seg-days" optional><Select id="seg-days" value={filters.lastOrderDays ?? ""} onChange={(e) => setF({ lastOrderDays: e.target.value ? Number(e.target.value) : undefined })}><option value="">Any time</option><option value="30">30 days</option><option value="90">90 days</option><option value="180">6 months</option><option value="365">12 months</option></Select></Field>
            <Field label="State" htmlFor="seg-state" optional className="sm:col-span-2"><Select id="seg-state" value={filters.states?.[0] ?? ""} onChange={(e) => setF({ states: e.target.value ? [e.target.value] : undefined })}><option value="">All states</option>{STATES.map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
          </div>
          <Button variant="secondary" onClick={countSegment} disabled={segBusy}>{segBusy ? "Counting..." : "Count matching customers"}</Button>
          {seg && <div role="status" className="rounded-lg border border-border bg-surface2 p-3 text-sm"><p className="font-medium">{formatNumberIndian(seg.count)} customers: {seg.description.join(", ")}</p><p className="text-muted">{seg.hint}</p></div>}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Add to" htmlFor="up-target">
          <Select id="up-target" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="NEW">A new audience</option>
            {lists.map((l) => <option key={l.defId} value={l.defId}>{l.name}</option>)}
          </Select>
        </Field>
        {target === "NEW" ? (
          <Field label="Audience name" htmlFor="up-name"><Input id="up-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Repeat buyers 2026" maxLength={100} /></Field>
        ) : (
          <Field label="What should happen to the old list?" htmlFor="up-mode" hint={replace ? "The old customers are removed first." : "New customers are added to the ones already there."}>
            <Select id="up-mode" value={replace ? "REPLACE" : "ADD"} onChange={(e) => setReplace(e.target.value === "REPLACE")}><option value="ADD">Add to the existing list</option><option value="REPLACE">Replace the whole list</option></Select>
          </Field>
        )}
      </div>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[hsl(var(--accent))]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>I have these customers&apos; permission to use their details for advertising, and I agree to Meta&apos;s Custom Audience terms.</span>
      </label>
      {error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {busy && <Progress value={pct} />}
      <div className="flex justify-end"><Button disabled={!canReview || busy} onClick={() => setOpen(true)}>Review before uploading</Button></div>

      <PreviewConfirm open={open} onClose={() => !busy && setOpen(false)} onConfirm={run} busy={busy} simulated={simulated} safeLabel="Upload customers" title="Upload this customer list?"
        summary={[
          `${formatNumberIndian(usable)} customers will be ${target !== "NEW" && replace ? "used to replace" : target !== "NEW" ? "added to" : "put into a new audience called"} "${target === "NEW" ? name.trim() : lists.find((l) => l.defId === target)?.name}".`,
          source === "CSV" ? `${formatNumberIndian(Math.max(0, total - usable))} rows with no usable email or phone are skipped.` : "Customers come from your Shopify data in AdPilot.",
          "Emails and phone numbers are scrambled before sending. AdPilot does not store them.",
          "Nothing is shown to anyone. This only builds the audience.",
        ]} warnings={target !== "NEW" && replace ? ["Replacing removes everyone currently in this audience first."] : undefined} />
    </Card>
  );
}
