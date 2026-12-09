"use client";
import { useState } from "react";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { ChipSelect, Field, PreviewConfirm } from "@/components/studio";
import { formatNumberIndian } from "@/lib/format";
import { checkLookalikeSeed, createLookalikes, listAudiences } from "@/server/meta-studio/audiences";
import { useLoad } from "./use-load";

const RATIOS = Array.from({ length: 10 }, (_, i) => String(i + 1));
const approx = (pct: number) => `about ${(pct * 1.4).toFixed(pct * 1.4 % 1 === 0 ? 0 : 1)} crore people`;

export function LookalikeCreator({ accountId, simulated, reloadKey, onDone }: { accountId: string; simulated: boolean; reloadKey: number; onDone: () => void }) {
  const { data, loading, error } = useLoad(() => listAudiences(accountId), [accountId, reloadKey]);
  const seeds = (data?.rows ?? []).filter((r) => r.kind !== "LOOKALIKE" && r.kind !== "SAVED" && r.status === "READY");
  const [seed, setSeed] = useState("");
  const [check, setCheck] = useState<{ ok: boolean; message: string; seedSize?: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const [ratios, setRatios] = useState<string[]>(["1"]);
  const [pattern, setPattern] = useState("{name} - Lookalike {pct}%");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seedName = seeds.find((s) => s.externalId === seed)?.name ?? "";
  const nums = ratios.map(Number).sort((a, b) => a - b);

  async function pick(id: string) {
    setSeed(id); setCheck(null); setErr(null);
    if (!id) return;
    setChecking(true);
    const r = await checkLookalikeSeed(accountId, id);
    setChecking(false);
    if (!r.ok) { setErr(r.error); return; }
    setCheck(r.data);
  }
  async function create() {
    setBusy(true); setErr(null);
    const r = await createLookalikes(accountId, { seedExternalId: seed, ratios: nums, namePattern: pattern });
    setBusy(false); setOpen(false);
    if (!r.ok) { setErr(r.error); toast.error(r.error); return; }
    toast.success(`${r.data.created.length} lookalike${r.data.created.length > 1 ? "s" : ""} requested${r.data.simulated ? " (simulated)" : ""}. They usually take a few hours to build.`);
    setSeed(""); setCheck(null);
    onDone();
  }

  return (
    <Card className="space-y-5 p-4 sm:p-5">
      <div>
        <h3 className="text-base font-semibold">Lookalike audiences</h3>
        <p className="text-sm text-muted">A lookalike is a group of people in India who are similar to your best customers. Pick a starting audience and how closely Meta should match it.</p>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Field label="Start from this audience" htmlFor="lk-seed" hint={loading ? "Loading your audiences..." : seeds.length === 0 ? "You need a ready audience first. Upload your customers on the Create tab." : "Your best customers make the best starting point."}>
        <Select id="lk-seed" value={seed} onChange={(e) => void pick(e.target.value)} disabled={loading || seeds.length === 0}>
          <option value="">Choose an audience</option>
          {seeds.map((s) => <option key={s.key} value={s.externalId}>{s.name}{s.sizeUpper ? ` (${formatNumberIndian(s.sizeUpper)} people)` : ""}</option>)}
        </Select>
      </Field>
      {checking && <p className="text-sm text-muted" role="status">Checking the audience is big enough...</p>}
      {check && (
        <p role="status" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${check.ok ? "border-success/40 bg-success/10" : "border-warning/40 bg-warning/10"}`}>
          {check.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success" aria-hidden /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />}
          <span>{check.message}</span>
        </p>
      )}
      <div className="space-y-2">
        <p className="text-sm font-medium">How similar? Pick one or more sizes</p>
        <ChipSelect label="Lookalike sizes in percent" multiple options={RATIOS.map((r) => ({ value: r, label: `${r}%` }))} value={ratios} onChange={(v) => setRatios(v.length ? v : ratios)} />
        <p className="text-xs text-muted">1% is the closest match and the smallest group ({approx(1)}). Higher numbers reach more people but are less similar. 10% is {approx(10)}. A good start is 1% for sales and 3 to 5% to scale.</p>
        <ul className="grid gap-1 text-xs text-muted sm:grid-cols-2">{nums.map((n) => <li key={n}><span className="font-medium text-fg">{n}%</span> {approx(n)}</li>)}</ul>
      </div>
      <Field label="Name pattern" htmlFor="lk-name" hint="{name} is the starting audience, {pct} is the size.">
        <Input id="lk-name" value={pattern} onChange={(e) => setPattern(e.target.value)} maxLength={120} />
      </Field>
      <p className="text-xs text-muted">Country: India. Lookalikes take Meta a few hours to build, so check back later. The status updates on the All audiences tab.</p>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      <div className="flex justify-end"><Button disabled={!seed || (check ? !check.ok : true) || nums.length === 0} onClick={() => setOpen(true)}>Review</Button></div>
      <PreviewConfirm open={open} onClose={() => setOpen(false)} busy={busy} simulated={simulated} safeLabel="Create lookalikes" onConfirm={create} title="Create lookalike audiences?"
        summary={[`${nums.length} lookalike${nums.length > 1 ? "s" : ""} in India, based on "${seedName}".`, `Sizes: ${nums.map((n) => `${n}%`).join(", ")}.`, `Named like "${pattern.replace("{name}", seedName).replace("{pct}", String(nums[0] ?? 1))}".`, "Meta needs a few hours to build them. Nothing is shown to anyone and nothing spends."]} />
    </Card>
  );
}
