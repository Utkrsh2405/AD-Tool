"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { MAX_WHATSAPP_NUMBERS, parseWhatsappNumbers } from "@/server/automation/model";
import { saveDailyReport, saveReportCurrency, saveWhatsapp } from "@/server/automation/actions";

const lbl = "block text-xs font-medium text-muted";

function Notice({ children }: { children: React.ReactNode }) {
  return <div role="note" className="flex items-start gap-2 rounded-lg border border-border bg-surface2 p-3 text-sm text-muted"><Info size={16} className="mt-0.5 shrink-0" aria-hidden /><div>{children}</div></div>;
}

export function ReportsTab({ enabled, recipients, canEdit, emailConfigured }: { enabled: boolean; recipients: string[]; canEdit: boolean; emailConfigured: boolean }) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [text, setText] = useState(recipients.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = (nextOn: boolean) => start(async () => {
    setError(null);
    const r = await saveDailyReport({ enabled: nextOn, recipients: text.split(/[,;\s]+/).filter(Boolean) });
    if (r.ok) { setOn(nextOn); toast.success(nextOn ? "Daily report is on." : "Daily report is off."); router.refresh(); }
    else { setError(r.error); toast.error(r.error); }
  });
  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-sm font-medium">Daily campaign report by email</h2><p className="mt-1 text-sm text-muted">A summary of yesterday&apos;s spend, sales and ROAS, sent every morning at 9:00 AM IST as a PDF.</p></div>
        <Switch checked={on} onChange={(v) => save(v)} label="Send the daily campaign report" disabled={!canEdit || busy} />
      </div>
      <div><label className={lbl} htmlFor="ar-rec">Send to (email addresses, up to 10)</label>
        <Input id="ar-rec" type="text" inputMode="email" value={text} disabled={!canEdit} placeholder="founder@yourbrand.in, ads@yourbrand.in" onChange={(e) => setText(e.target.value)} /></div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!emailConfigured && <Notice>Email sending is not set up on this workspace yet, so the report is scheduled but will not be delivered until it is.</Notice>}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">Uses your existing Reports schedule. You can see it under Reports.</p>
        {canEdit && <Button variant="secondary" disabled={busy} onClick={() => save(on)}>{busy ? "Saving..." : "Save recipients"}</Button>}
      </div>
    </Card>
  );
}

export interface WhatsappState { enabled: boolean; numbers: string[]; dailyReport: boolean; ownershipGroup: string }

export function WhatsappTab({ initial, groups, canEdit }: { initial: WhatsappState; groups: string[]; canEdit: boolean }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [text, setText] = useState(initial.numbers.join(", "));
  const [busy, start] = useTransition();
  const parsed = parseWhatsappNumbers(text);
  const problem = parsed.invalid.length ? `Not an Indian mobile number: ${parsed.invalid.join(", ")}` : parsed.tooMany ? `Up to ${MAX_WHATSAPP_NUMBERS} numbers.` : null;
  const save = () => start(async () => {
    const r = await saveWhatsapp({ enabled: s.enabled, numbers: text, dailyReport: s.dailyReport, ownershipGroup: s.ownershipGroup });
    if (r.ok) { setText(r.numbers.join(", ")); toast.success("WhatsApp settings saved."); router.refresh(); } else toast.error(r.error);
  });
  return (
    <Card className="space-y-4">
      <Notice><span className="font-medium text-fg">WhatsApp delivery needs a provider connection (coming soon).</span> You can save your preferences now. No WhatsApp messages are sent yet.</Notice>
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="flex items-center gap-2 text-sm font-medium">WhatsApp updates <Badge tone="soon">Soon</Badge></h2><p className="mt-1 text-sm text-muted">Get alerts and reports on WhatsApp instead of email.</p></div>
        <Switch checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} label="Turn on WhatsApp updates" disabled={!canEdit} />
      </div>
      <div><label className={lbl} htmlFor="wa-num">Mobile numbers (up to {MAX_WHATSAPP_NUMBERS}, separate with commas)</label>
        <Input id="wa-num" inputMode="tel" value={text} disabled={!canEdit} placeholder="98765 43210, +91 91234 56780" aria-invalid={!!problem} aria-describedby="wa-num-help" onChange={(e) => setText(e.target.value)} />
        <p id="wa-num-help" className={`mt-1 text-xs ${problem ? "text-danger" : "text-muted"}`}>{problem ?? `${parsed.numbers.length} of ${MAX_WHATSAPP_NUMBERS} valid Indian mobile numbers.`}</p></div>
      <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-medium">Daily report on WhatsApp</p><p className="text-xs text-muted">A short summary each morning.</p></div>
        <Switch checked={s.dailyReport} onChange={(v) => setS({ ...s, dailyReport: v })} label="Send a daily report on WhatsApp" disabled={!canEdit} /></div>
      <div><label className={lbl} htmlFor="wa-grp">Ownership group (optional)</label>
        <Select id="wa-grp" value={s.ownershipGroup} disabled={!canEdit} onChange={(e) => setS({ ...s, ownershipGroup: e.target.value })}>
          <option value="">All campaigns</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}
          {s.ownershipGroup && !groups.includes(s.ownershipGroup) && <option value={s.ownershipGroup}>{s.ownershipGroup}</option>}</Select>
        <p className="mt-1 text-xs text-muted">Only send updates for campaigns in this group. Groups come from Campaign Tag Manager.</p></div>
      {canEdit && <div className="flex justify-end"><Button onClick={save} disabled={busy || !!problem}>{busy ? "Saving..." : "Save settings"}</Button></div>}
    </Card>
  );
}

export function CurrencyTab({ currency, canEdit }: { currency: string; canEdit: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(currency);
  const [busy, start] = useTransition();
  const save = () => start(async () => {
    const r = await saveReportCurrency(v);
    if (r.ok) { toast.success("Report currency saved."); router.refresh(); } else toast.error(r.error);
  });
  return (
    <Card className="space-y-4">
      <div><h2 className="text-sm font-medium">Report currency</h2><p className="mt-1 text-sm text-muted">The currency your reports are labelled in. Indian rupees (INR) is the default.</p></div>
      <div className="max-w-xs"><label className={lbl} htmlFor="cur">Currency</label>
        <Select id="cur" value={v} disabled={!canEdit} onChange={(e) => setV(e.target.value)}><option value="INR">Indian rupee (INR)</option><option value="USD">US dollar (USD)</option></Select></div>
      <Notice><span className="font-medium text-fg">Currency conversion is coming soon.</span> Your ad accounts report in their own currency and AdPilot has no exchange-rate source yet, so amounts are not converted. This setting only changes the label.</Notice>
      {canEdit ? <div><Button onClick={save} disabled={busy || v === currency}>{busy ? "Saving..." : "Save currency"}</Button></div> : <p className="text-xs text-muted">Only an Admin can change this.</p>}
    </Card>
  );
}
