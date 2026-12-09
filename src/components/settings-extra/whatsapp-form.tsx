"use client";
import { useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { WA_TYPES } from "@/lib/integrations-hub/catalog";
import { saveWhatsappAction } from "@/server/whatsapp/actions";

export interface WhatsappInitial { numbers: string[]; optInAlerts: boolean; optInDigests: boolean; prefs: Record<string, boolean> }

export function WhatsappForm({ initial, canEdit }: { initial: WhatsappInitial; canEdit: boolean }) {
  const [numbers, setNumbers] = useState<string[]>(initial.numbers.length ? initial.numbers : [""]);
  const [alerts, setAlerts] = useState(initial.optInAlerts);
  const [digests, setDigests] = useState(initial.optInDigests);
  const [prefs, setPrefs] = useState<Record<string, boolean>>(initial.prefs);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = () => {
    setError(null);
    start(async () => {
      const r = await saveWhatsappAction({ numbers, optInAlerts: alerts, optInDigests: digests, prefs });
      if (r.ok) toast.success(r.message);
      else { setError(r.error); toast.error(r.error); }
    });
  };

  return (
    <div className="space-y-4">
      <p role="note" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
        No WhatsApp provider is connected yet, so nothing is sent. Your choices are saved and will be used once WhatsApp sending is available.
      </p>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">Phone numbers</h2>
          <Badge tone="soon">Verification: Soon</Badge>
        </div>
        <p className="text-sm text-muted">Add up to 5 numbers. Use 10 digits for India, or start with + and the country code. Numbers are not verified yet.</p>
        <ul className="space-y-2">
          {numbers.map((n, i) => (
            <li key={i} className="flex items-center gap-2">
              <Input inputMode="tel" value={n} aria-label={`WhatsApp number ${i + 1}`} placeholder="98765 43210" disabled={!canEdit}
                onChange={(e) => setNumbers(numbers.map((x, j) => (j === i ? e.target.value : x)))} />
              {canEdit && numbers.length > 1 && (
                <Button variant="ghost" aria-label={`Remove number ${i + 1}`} onClick={() => setNumbers(numbers.filter((_, j) => j !== i))}><X className="h-4 w-4" aria-hidden /></Button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && numbers.length < 5 && (
          <Button variant="secondary" onClick={() => setNumbers([...numbers, ""])}><Plus className="h-4 w-4" aria-hidden />Add a number</Button>
        )}
      </Card>

      <Card className="space-y-4">
        <h2 className="font-medium">What to send</h2>
        <p className="text-sm text-muted">By turning these on you confirm the people at these numbers agreed to get WhatsApp messages from you.</p>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span>Alerts</span>
          <Switch checked={alerts} onChange={setAlerts} label="Send alerts on WhatsApp" disabled={!canEdit} />
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span>Daily digest</span>
          <Switch checked={digests} onChange={setDigests} label="Send a daily digest on WhatsApp" disabled={!canEdit} />
        </div>
      </Card>

      <Card className="space-y-3">
        <h2 className="font-medium">Which alerts</h2>
        <p className="text-sm text-muted">Same kinds as your notification centre. Applies only when alerts are turned on.</p>
        <ul className="divide-y divide-border">
          {WA_TYPES.map((t) => (
            <li key={t.type} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium">{t.label}</p>
                <p className="text-xs text-muted">{t.hint}</p>
              </div>
              <Switch checked={prefs[t.type] ?? t.type === "ALERT"} onChange={(v) => setPrefs({ ...prefs, [t.type]: v })} label={`${t.label} on WhatsApp`} disabled={!canEdit || !alerts} />
            </li>
          ))}
        </ul>
      </Card>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {canEdit ? <Button onClick={save} disabled={pending}>{pending ? "Saving..." : "Save"}</Button> : <p className="text-sm text-muted">Only an admin can change this.</p>}
    </div>
  );
}
