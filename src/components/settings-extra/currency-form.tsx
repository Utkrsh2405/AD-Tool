"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { CURRENCY_LABEL, DISPLAY_CURRENCIES, formatMoney, isRateStale, type DisplayCurrency } from "@/lib/integrations-hub/currency";
import { saveReportCurrencyAction } from "@/server/report-settings/actions";

export function CurrencyForm({ initial, today, canEdit }: {
  initial: { currency: DisplayCurrency; inrPerUnit: number | null; rateDate: string | null }; today: string; canEdit: boolean;
}) {
  const [currency, setCurrency] = useState<DisplayCurrency>(initial.currency);
  const [rate, setRate] = useState(initial.inrPerUnit ? String(initial.inrPerUnit) : "");
  const [date, setDate] = useState(initial.rateDate ?? today);
  const [saved, setSaved] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const num = rate.trim() === "" ? null : Number(rate);
  const draft = { currency, inrPerUnit: currency === "INR" ? null : num !== null && Number.isFinite(num) ? num : null, rateDate: currency === "INR" ? null : date };
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const save = () => {
    setError(null);
    start(async () => {
      const r = await saveReportCurrencyAction(draft);
      if (r.ok) { setSaved(draft); toast.success(r.message); } else { setError(r.error); toast.error(r.error); }
    });
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Show reports in</span>
            <Select value={currency} onChange={(e) => setCurrency(e.target.value as DisplayCurrency)} disabled={!canEdit}>
              {DISPLAY_CURRENCIES.map((c) => <option key={c} value={c}>{CURRENCY_LABEL[c]}</option>)}
            </Select>
          </label>
          {currency !== "INR" && (
            <>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Rupees for 1 {currency}</span>
                <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="for example 84.50" disabled={!canEdit} />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Rate is from</span>
                <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} disabled={!canEdit} />
              </label>
            </>
          )}
        </div>
        {currency !== "INR" && (
          <p className="text-sm text-muted">
            You type the rate yourself. We never look up live exchange rates, so update it when the rate moves.
            {draft.inrPerUnit ? <> Example: {formatMoney(100000, { currency, inrPerUnit: draft.inrPerUnit, rateDate: draft.rateDate })} is how ₹1,00,000 will look.</> : null}
          </p>
        )}
        {isRateStale(saved, today) && (
          <p role="status" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
            Your saved rate is more than 30 days old. Please check it.
          </p>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        {canEdit ? (
          <Button onClick={save} disabled={pending || !dirty}>{pending ? "Saving..." : "Save"}</Button>
        ) : (
          <p className="text-sm text-muted">Only an admin can change this.</p>
        )}
      </Card>
      <Card className="space-y-1 text-sm">
        <p className="font-medium">What this changes</p>
        <p className="text-muted">
          Only how amounts are shown in reports. Your data, targets and rules are always stored and calculated in rupees, so ROAS and
          percentages never change. Converted amounts are estimates at the rate you entered, not what a bank or ad platform would charge.
        </p>
        <p className="text-muted">Pages that have not switched to this setting yet keep showing rupees.</p>
      </Card>
    </div>
  );
}
