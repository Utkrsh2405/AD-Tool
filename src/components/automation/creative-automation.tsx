"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Info, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { APPROVAL_EXPLAINER, RUN_FREQUENCIES, type ManagedKind, type RunFrequency } from "@/server/automation/model";
import { setAutoApply, setCreativeToggle, setRunFrequency } from "@/server/automation/actions";

export interface CreativeAutomationState {
  toggles: Record<ManagedKind, boolean>;
  frequency: RunFrequency;
  autoApply: boolean;
  engineActive: boolean;
}

const ROWS: { kind: ManagedKind; title: string; help: string }[] = [
  { kind: "autoPriceUpdate", title: "Auto price updation", help: "Keep out-of-stock products and products with an old price out of your custom and dynamic ads." },
  { kind: "pauseOutOfStockAds", title: "Pause out-of-stock ads", help: "Suggest pausing any ad whose product has run out of stock, so you do not pay for clicks you cannot serve." },
  { kind: "stopLossCreatives", title: "Stop loss for creative", help: "Suggest pausing a creative that has spent over Rs 2,000 in 7 days and earns less than it costs." },
  { kind: "stopLossAds", title: "Stop loss for ads", help: "Suggest pausing an ad that has spent over Rs 1,500 in 3 days and earns less than it costs." },
];

export function CreativeAutomation({ initial, canEdit, isAdmin }: { initial: CreativeAutomationState; canEdit: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [busy, start] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const toggle = (kind: ManagedKind, on: boolean) => start(async () => {
    const prev = s.toggles[kind];
    setS((x) => ({ ...x, toggles: { ...x.toggles, [kind]: on } }));
    const r = await setCreativeToggle(kind, on);
    if (!r.ok) { setS((x) => ({ ...x, toggles: { ...x.toggles, [kind]: prev } })); toast.error(r.error); return; }
    toast.success(on ? "Switched on. It will ask before changing anything." : "Switched off.");
    router.refresh();
  });
  const freq = (f: RunFrequency) => start(async () => {
    const prev = s.frequency;
    setS((x) => ({ ...x, frequency: f }));
    const r = await setRunFrequency(f);
    if (!r.ok) { setS((x) => ({ ...x, frequency: prev })); toast.error(r.error); } else toast.success("Check frequency saved.");
  });
  const apply = (on: boolean, text?: string) => start(async () => {
    setErr(null);
    const r = await setAutoApply(on, text);
    if (!r.ok) { setErr(r.error); if (!on) toast.error(r.error); return; }
    setS((x) => ({ ...x, autoApply: on })); setConfirmOpen(false); setConfirm("");
    toast.success(on ? "These rules can now act on their own." : "These rules will ask for approval again.");
    router.refresh();
  });

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm">
        <ShieldCheck size={18} className="mt-0.5 shrink-0 text-success" aria-hidden />
        <p className="text-muted">{APPROVAL_EXPLAINER}</p>
      </div>
      {!s.engineActive && (
        <div role="note" className="flex items-start gap-2 rounded-lg border border-border bg-surface2 p-3 text-sm text-muted">
          <Info size={16} className="mt-0.5 shrink-0" aria-hidden />
          <p>Your choices are saved. Automatic checks for creatives and ads are being rolled out, so no suggestions will appear yet and nothing on your ad accounts will change.</p>
        </div>
      )}
      <Card className="divide-y divide-border p-0">
        {ROWS.map((r) => (
          <div key={r.kind} className="flex items-start justify-between gap-4 p-4">
            <div className="min-w-0"><p className="text-sm font-medium">{r.title}</p><p className="mt-0.5 text-sm text-muted">{r.help}</p></div>
            <Switch checked={s.toggles[r.kind]} onChange={(v) => toggle(r.kind, v)} label={`${s.toggles[r.kind] ? "Turn off" : "Turn on"} ${r.title}`} disabled={!canEdit || busy} />
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div><label htmlFor="cf" className="text-sm font-medium">Optimisation frequency</label><p className="mt-0.5 text-sm text-muted">{RUN_FREQUENCIES.find((f) => f.key === s.frequency)?.hint}</p></div>
          <Select id="cf" className="w-44" value={s.frequency} disabled={!canEdit || busy} onChange={(e) => freq(e.target.value as RunFrequency)}>
            {RUN_FREQUENCIES.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</Select>
        </div>
      </Card>

      <Card className="flex items-start justify-between gap-4">
        <div><p className="text-sm font-medium">Let these rules act without asking</p>
          <p className="mt-0.5 text-sm text-muted">{s.autoApply ? "They can pause ads on their own. Turn this off to go back to approving each change." : "Off. Recommended: keep approving each change yourself."}</p>
          {!isAdmin && <p className="mt-1 text-xs text-muted">Only an Admin can change this.</p>}</div>
        <Switch checked={s.autoApply} label="Let these rules act without asking" disabled={!isAdmin || busy} onChange={(v) => (v ? setConfirmOpen(true) : apply(false))} />
      </Card>

      <Dialog open={confirmOpen} onClose={() => { setConfirmOpen(false); setErr(null); }} title="Allow automatic changes?" description="These rules will pause ads on your live ad accounts without waiting for you. Every change is saved in the audit log.">
        <label htmlFor="aa-c" className="block text-xs font-medium text-muted">Type NO APPROVAL to confirm</label>
        <Input id="aa-c" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        {err && <p role="alert" className="mt-2 text-sm text-danger">{err}</p>}
        <div className="mt-4 flex justify-end gap-2"><Button variant="ghost" onClick={() => setConfirmOpen(false)}>Keep asking me</Button><Button variant="danger" disabled={busy} onClick={() => apply(true, confirm)}>Allow</Button></div>
      </Dialog>
    </div>
  );
}
