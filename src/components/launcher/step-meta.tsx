"use client";
import type { MetaCampaignSpec } from "@/lib/campaigns/types";
import { formatInr } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Choice, Field, Section, Select } from "./fields";
import { usePatch, useWizard } from "./wizard-context";

const toLocal = (iso?: string) => (iso ? iso.slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : undefined);

export function StepMeta() {
  const { state, options } = useWizard();
  const patch = usePatch();
  const m = state.spec.meta;
  if (!m) return null;
  const set = (p: Partial<MetaCampaignSpec>) => patch((s) => (s.meta ? { ...s, meta: { ...s.meta, ...p } } : s));
  const accounts = options.accounts.filter((a) => a.platform === "META");
  const needsCatalog = m.kind !== "SALES_MANUAL";
  const aud = m.audience;
  const setAud = (p: Partial<typeof aud>) => set({ audience: { ...aud, ...p } });

  return (
    <div className="space-y-6">
      <h2 className="text-base font-semibold">Meta setup</h2>
      {accounts.length > 1 && (
        <Field label="Ad account" path="meta.adAccountId">
          <Select value={m.adAccountId} onChange={(e) => set({ adAccountId: e.target.value })}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
      )}
      <Section title="Campaign type">
        <Choice name="Meta campaign type" value={m.kind} onChange={(kind) => set({ kind })} options={[
          { value: "ADVANTAGE_PLUS_SHOPPING", title: "Advantage+ Shopping", desc: "Meta's automated sales campaign. Least setup, usually best for stores." },
          { value: "SALES_MANUAL", title: "Sales (manual)", desc: "You control audience, placements and ad sets." },
          { value: "CATALOG_SALES", title: "Catalog sales", desc: "Shows products from your catalog to people likely to buy them." },
        ]} />
        {needsCatalog && (
          <Field label="Which products?" path="meta.productSetId" hint="Product sets come from your Catalog page.">
            <Select value={m.productSetId ?? ""} onChange={(e) => set({ productSetId: e.target.value || undefined })}>
              <option value="">All products in the catalog</option>
              {options.labelSets.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.memberCount} products)</option>)}
            </Select>
          </Field>
        )}
      </Section>
      <Section title="Budget">
        <Choice name="Budget control" value={m.budget.level} onChange={(level) => set({ budget: { ...m.budget, level } })} options={[
          { value: "CBO", title: "Meta decides (CBO)", desc: "One budget for the campaign. Meta moves money to the best ad sets." },
          { value: "ABO", title: "You decide (ABO)", desc: "Each ad set gets its own budget. More control, more manual work." },
        ]} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Budget type">
            <Select value={m.budget.type} onChange={(e) => set({ budget: { ...m.budget, type: e.target.value as "DAILY" | "LIFETIME" } })}>
              <option value="DAILY">Daily budget</option>
              <option value="LIFETIME">Lifetime budget (needs an end date)</option>
            </Select>
          </Field>
          <Field label={m.budget.type === "DAILY" ? "Per day (₹)" : "Total (₹)"} path="meta.budget.amount" hint={`About ${formatInr(m.budget.amount)}${m.budget.type === "DAILY" ? " a day" : " in total"}.`}>
            <Input type="number" min={1} value={m.budget.amount || ""} onChange={(e) => set({ budget: { ...m.budget, amount: Number(e.target.value) } })} />
          </Field>
          <Field label="Start" path="meta.startTime" hint="Leave empty to start when you switch it on.">
            <Input type="datetime-local" value={toLocal(m.startTime)} onChange={(e) => set({ startTime: fromLocal(e.target.value) })} />
          </Field>
          <Field label={m.budget.type === "LIFETIME" ? "End (required)" : "End (optional)"} path="meta.endTime">
            <Input type="datetime-local" value={toLocal(m.endTime)} onChange={(e) => set({ endTime: fromLocal(e.target.value) })} />
          </Field>
        </div>
      </Section>
      <Section title="Bidding">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Strategy" hint={{ LOWEST_COST: "Get the most orders for your budget.", COST_CAP: "Try to keep the cost per order near your cap.", ROAS_FLOOR: "Only spend when expected return meets your minimum." }[m.bidStrategy]}>
            <Select value={m.bidStrategy} onChange={(e) => set({ bidStrategy: e.target.value as MetaCampaignSpec["bidStrategy"] })}>
              <option value="LOWEST_COST">Lowest cost (recommended)</option>
              <option value="COST_CAP">Cost cap</option>
              <option value="ROAS_FLOOR">Minimum ROAS</option>
            </Select>
          </Field>
          {m.bidStrategy === "COST_CAP" && (
            <Field label="Cost per order cap (₹)" path="meta.bidAmount">
              <Input type="number" min={1} value={m.bidAmount ?? ""} onChange={(e) => set({ bidAmount: Number(e.target.value) })} />
            </Field>
          )}
          {m.bidStrategy === "ROAS_FLOOR" && (
            <Field label="Minimum ROAS (e.g. 3 = ₹3 back per ₹1)" path="meta.targetRoas">
              <Input type="number" min={0.1} step={0.1} value={m.targetRoas ?? ""} onChange={(e) => set({ targetRoas: Number(e.target.value) })} />
            </Field>
          )}
        </div>
      </Section>
      <Section title="Who sees it">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={aud.advantagePlusAudience} onChange={(e) => setAud({ advantagePlusAudience: e.target.checked })} />
          <span><span className="font-medium">Advantage+ audience (recommended)</span><span className="block text-xs text-muted">Meta finds buyers beyond your age and gender picks. Works best with enough budget.</span></span>
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Min age" path="meta.audience.ageMin"><Input type="number" min={18} max={65} value={aud.ageMin} onChange={(e) => setAud({ ageMin: Number(e.target.value) })} /></Field>
          <Field label="Max age" path="meta.audience.ageMax"><Input type="number" min={18} max={65} value={aud.ageMax} onChange={(e) => setAud({ ageMax: Number(e.target.value) })} /></Field>
          <Field label="Gender">
            <Select value={aud.genders} onChange={(e) => setAud({ genders: e.target.value as typeof aud.genders })}>
              <option value="all">Everyone</option><option value="female">Women</option><option value="male">Men</option>
            </Select>
          </Field>
        </div>
        <Field label="States (optional, comma separated)" hint="Location is India by default. Add states to narrow it, e.g. Maharashtra, Karnataka.">
          <Input value={(aud.regions ?? []).join(", ")} onChange={(e) => setAud({ regions: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
        </Field>
      </Section>
      <Section title="Where ads appear">
        <Choice name="Placements" value={m.placements === "AUTOMATIC" ? "AUTO" : "MANUAL"}
          onChange={(v) => set({ placements: v === "AUTO" ? "AUTOMATIC" : { facebook: true, instagram: true } })}
          options={[
            { value: "AUTO", title: "Automatic (recommended)", desc: "Meta shows ads wherever they perform best." },
            { value: "MANUAL", title: "Choose myself", desc: "Pick Facebook, Instagram or both." },
          ]} />
        {m.placements !== "AUTOMATIC" && (
          <div className="flex gap-4 text-sm">
            {(["facebook", "instagram"] as const).map((k) => {
              const pl = m.placements as { facebook: boolean; instagram: boolean };
              return (
                <label key={k} className="flex items-center gap-2">
                  <input type="checkbox" checked={pl[k]} onChange={(e) => set({ placements: { ...pl, [k]: e.target.checked } })} />
                  {k === "facebook" ? "Facebook" : "Instagram"}
                </label>
              );
            })}
          </div>
        )}
      </Section>
    </div>
  );
}
