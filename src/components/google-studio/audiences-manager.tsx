"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import type { GoogleUserListItem } from "@/lib/studio/google-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { CsvDropzone, Field, PreviewConfirm, SimulatedBadge, type CsvResult } from "@/components/studio";
import { createVisitorsAudienceAction, deleteAudienceAction, listAudiencesAction, startCustomerMatchAction, uploadCustomerChunkAction } from "@/server/google-studio/actions-audience";
import type { AudienceView, StudioState } from "@/server/google-studio/types";
import { normaliseEmail, normalisePhoneE164 } from "@/server/google-studio/pure";
import { formatNumberIndian, timeAgo } from "@/lib/format";

const STATUS_TONE: Record<string, "neutral" | "success" | "warning" | "danger"> = { READY: "success", OPEN: "success", POPULATING: "warning", PROCESSING: "warning", UPLOADING: "warning", FAILED: "danger" };
const STATUS_LABEL: Record<string, string> = { READY: "Ready", OPEN: "Ready", POPULATING: "Filling up", PROCESSING: "Google is matching", UPLOADING: "Uploading", FAILED: "Problem" };

function guessCols(headers: string[]) {
  return { email: headers.find((h) => /e-?mail/i.test(h)) ?? "", phone: headers.find((h) => /phone|mobile|contact/i.test(h)) ?? "" };
}

export function AudiencesManager({ state }: { state: StudioState }) {
  const [data, setData] = useState<{ audiences: AudienceView[]; remote: GoogleUserListItem[]; error?: string } | null>(null);
  const [tab, setTab] = useState("visitors");
  const [del, setDel] = useState<AudienceView | null>(null);
  const load = useCallback(async () => { try { setData(await listAudiencesAction()); } catch { setData({ audiences: [], remote: [], error: "Could not load audiences." }); } }, []);
  useEffect(() => { void load(); }, [load]);

  // website visitors
  const [vName, setVName] = useState("");
  const [vKind, setVKind] = useState<"URL_CONTAINS" | "EVENT">("URL_CONTAINS");
  const [vValue, setVValue] = useState("");
  const [vDays, setVDays] = useState(30);
  const [vBusy, setVBusy] = useState(false);
  const [vConfirm, setVConfirm] = useState(false);

  // customer match
  const [csv, setCsv] = useState<CsvResult | null>(null);
  const [emailCol, setEmailCol] = useState("");
  const [phoneCol, setPhoneCol] = useState("");
  const [cmName, setCmName] = useState("");
  const [consent, setConsent] = useState(false);
  const [cmConfirm, setCmConfirm] = useState(false);
  const [cmBusy, setCmBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const rows = useMemo(() => (csv ? csv.rows.map((r) => ({ email: emailCol ? r[emailCol] : undefined, phone: phoneCol ? r[phoneCol] : undefined })) : []), [csv, emailCol, phoneCol]);
  const counts = useMemo(() => {
    const seen = new Set<string>(); let valid = 0, invalid = 0, dup = 0;
    for (const r of rows) {
      const e = r.email ? normaliseEmail(r.email) : null; const p = r.phone ? normalisePhoneE164(r.phone) : null;
      if (!e && !p) { invalid++; continue; }
      const k = `${e ?? ""}|${p ?? ""}`; if (seen.has(k)) { dup++; continue; } seen.add(k); valid++;
    }
    return { valid, invalid, dup };
  }, [rows]);

  async function createVisitors() {
    setVBusy(true);
    const r = await createVisitorsAudienceAction({ name: vName, membershipDays: vDays, rule: vKind === "URL_CONTAINS" ? { type: "URL_CONTAINS", value: vValue } : { type: "EVENT", eventName: vValue } });
    setVBusy(false); setVConfirm(false);
    if (!r.ok) { toast.error(r.error); return; }
    toast.success("Audience created. Google fills it as people visit."); setVName(""); setVValue(""); void load();
  }

  async function uploadCustomers() {
    setCmBusy(true); setProgress(0);
    const start = await startCustomerMatchAction({ name: cmName, consent, totalRows: counts.valid + counts.dup, invalidRows: counts.invalid });
    if (!start.ok) { setCmBusy(false); setCmConfirm(false); toast.error(start.error); return; }
    const CH = 2000;
    for (let i = 0; i < rows.length; i += CH) {
      const last = i + CH >= rows.length;
      const r = await uploadCustomerChunkAction(start.audienceId, rows.slice(i, i + CH), last);
      if (!r.ok) { setCmBusy(false); setCmConfirm(false); toast.error(r.error); void load(); return; }
      setProgress(Math.min(100, Math.round(((i + CH) / rows.length) * 100)));
    }
    setCmBusy(false); setCmConfirm(false); setCsv(null); setCmName(""); setConsent(false);
    toast.success("Upload finished. Google needs a few hours to match your customers."); void load();
  }

  if (!data) return <div aria-busy="true" aria-label="Loading audiences" className="space-y-3"><Skeleton className="h-10 w-72" /><Skeleton className="h-40" /></div>;
  const ready = !!csv && (emailCol || phoneCol) && counts.valid > 0 && consent && cmName.trim().length > 0;

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
      <div className="space-y-4">
        <Tabs label="Audience type" value={tab} onChange={setTab} items={[{ id: "visitors", label: "Website visitors" }, { id: "customers", label: "Customer list" }]} />
        {tab === "visitors" ? (
          <div className="space-y-4 rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted">Collect people who visited pages of your site, so you can show them ads again (remarketing). Google needs about 1,000 visitors in a list before it can be used.</p>
            <Field label="Audience name" htmlFor="v-name"><Input id="v-name" value={vName} maxLength={80} onChange={(e) => setVName(e.target.value)} placeholder="Viewed shoes, last 30 days" /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Who counts" htmlFor="v-kind"><Select id="v-kind" value={vKind} onChange={(e) => setVKind(e.target.value as typeof vKind)}><option value="URL_CONTAINS">Visited a page containing...</option><option value="EVENT">Did an action (like add to cart)</option></Select></Field>
              <Field label={vKind === "URL_CONTAINS" ? "Part of the page address" : "Action name"} htmlFor="v-val" hint={vKind === "URL_CONTAINS" ? "For example /collections/shoes" : "For example add_to_cart"}><Input id="v-val" value={vValue} onChange={(e) => setVValue(e.target.value)} /></Field>
            </div>
            <Field label="Keep people in the list for (days)" htmlFor="v-days" hint="1 to 540 days."><Input id="v-days" type="number" min={1} max={540} value={vDays} onChange={(e) => setVDays(Math.max(1, Math.min(540, Number(e.target.value) || 1)))} /></Field>
            <Button disabled={!state.canWrite || !vName.trim() || !vValue.trim()} onClick={() => setVConfirm(true)}>Preview and create</Button>
            {!state.canWrite && <p className="text-xs text-warning">You need Marketer access.</p>}
          </div>
        ) : (
          <div className="space-y-4 rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted">Upload a list of your customers. Emails and phone numbers are scrambled (hashed) on our server in memory and sent to Google. We never store them. Shopify customer data in AdPilot is already stored scrambled with a private key, so a CSV export is needed here.</p>
            <CsvDropzone label="Customer file (CSV)" onParsed={(r) => { setCsv(r); if (r) { const g = guessCols(r.headers); setEmailCol(g.email); setPhoneCol(g.phone); } }} />
            {csv && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Email column" htmlFor="cm-email"><Select id="cm-email" value={emailCol} onChange={(e) => setEmailCol(e.target.value)}><option value="">None</option>{csv.headers.map((h) => <option key={h}>{h}</option>)}</Select></Field>
                  <Field label="Phone column" htmlFor="cm-phone" hint="Indian mobile numbers are fixed to +91 format."><Select id="cm-phone" value={phoneCol} onChange={(e) => setPhoneCol(e.target.value)}><option value="">None</option>{csv.headers.map((h) => <option key={h}>{h}</option>)}</Select></Field>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-sm" aria-live="polite">
                  <div className="rounded-lg bg-success/10 p-2"><p className="font-semibold text-success tabular-nums">{formatNumberIndian(counts.valid)}</p><p className="text-xs text-muted">Usable</p></div>
                  <div className="rounded-lg bg-warning/10 p-2"><p className="font-semibold text-warning tabular-nums">{formatNumberIndian(counts.dup)}</p><p className="text-xs text-muted">Repeats</p></div>
                  <div className="rounded-lg bg-danger/10 p-2"><p className="font-semibold text-danger tabular-nums">{formatNumberIndian(counts.invalid)}</p><p className="text-xs text-muted">Unusable</p></div>
                </div>
                {counts.valid > 0 && counts.valid < 1000 && <p className="text-xs text-warning">Google usually needs at least 1,000 matched people to use a list. A smaller list can still be uploaded.</p>}
                <Field label="Audience name" htmlFor="cm-name"><Input id="cm-name" value={cmName} maxLength={80} onChange={(e) => setCmName(e.target.value)} placeholder="Past customers" /></Field>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[hsl(var(--accent))]" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>These customers agreed to get marketing from us, and I am allowed to share their details with Google for ads.</span></label>
                <Button disabled={!ready || !state.canWrite} onClick={() => setCmConfirm(true)}>Preview and upload</Button>
              </>
            )}
          </div>
        )}
      </div>

      <section aria-label="Your audiences">
        <h2 className="mb-2 text-sm font-semibold">Your audiences {state.demo && <SimulatedBadge />}</h2>
        {data.error && <p role="alert" className="mb-2 text-xs text-warning">{data.error}</p>}
        {data.audiences.length === 0 && data.remote.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted">No audiences yet. Create one on the left.</p> : (
          <ul className="space-y-2">
            {data.audiences.map((a) => (
              <li key={a.id} className="rounded-lg border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-medium">{a.name}</p><p className="text-xs text-muted">{a.kind === "CUSTOMER_MATCH" ? "Customer list" : "Website visitors"} · {timeAgo(a.createdAt)}{a.sizeEstimate ? ` · ${formatNumberIndian(a.sizeEstimate)} uploaded` : ""}</p></div>
                  <div className="flex items-center gap-1"><Badge tone={STATUS_TONE[a.status] ?? "neutral"}>{STATUS_LABEL[a.status] ?? a.status}</Badge>{state.canWrite && <Button variant="ghost" aria-label={`Remove ${a.name} from AdPilot`} className="px-1.5" onClick={() => setDel(a)}><Trash2 size={14} aria-hidden /></Button>}</div></div>
                {a.statusDetail && <p className="mt-1 text-xs text-muted">{a.statusDetail}</p>}
              </li>
            ))}
            {data.remote.filter((r) => !data.audiences.some((a) => a.id === r.userListId)).map((r) => (
              <li key={r.userListId} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card p-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{r.name}</p><p className="text-xs text-muted">From Google Ads{r.sizeSearch ? ` · about ${formatNumberIndian(r.sizeSearch)} people` : ""}</p></div><Badge tone={r.ready ? "success" : "warning"}>{r.ready ? "Ready" : "Filling up"}</Badge></li>
            ))}
          </ul>
        )}
      </section>

      <PreviewConfirm open={vConfirm} onClose={() => setVConfirm(false)} onConfirm={createVisitors} busy={vBusy} simulated={state.demo} safeLabel="Create audience" title="Create website visitors audience"
        summary={[`Creates "${vName}" in Google Ads.`, vKind === "URL_CONTAINS" ? `People who visit a page with "${vValue}" join the list for ${vDays} days.` : `People who do "${vValue}" join the list for ${vDays} days.`, "It cannot spend money by itself."]} />
      <PreviewConfirm open={cmConfirm} onClose={() => !cmBusy && setCmConfirm(false)} onConfirm={uploadCustomers} busy={cmBusy} simulated={state.demo} safeLabel="Upload customers" title="Upload customer list to Google"
        summary={[`Sends ${formatNumberIndian(counts.valid)} customers (scrambled, not readable) to a new list "${cmName}".`, `${formatNumberIndian(counts.invalid + counts.dup)} ${counts.invalid + counts.dup === 1 ? "row is" : "rows are"} skipped (unusable or repeats).`, "Nothing identifiable is saved in AdPilot. This cannot spend money by itself."]}>
        {cmBusy && <div aria-label="Upload progress"><Progress value={progress} /></div>}
      </PreviewConfirm>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} danger confirmLabel="Remove" title="Remove this audience from AdPilot?" description="The list stays in your Google Ads account. Only our record is removed." onConfirm={async () => { const r = await deleteAudienceAction(del!.id); setDel(null); if (r.ok) { toast.success("Removed."); void load(); } else toast.error(r.error); }} />
    </div>
  );
}
