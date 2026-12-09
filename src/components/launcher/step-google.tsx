"use client";
import type { GoogleCampaignSpec } from "@/lib/campaigns/types";
import { formatInr } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Choice, Field, Section, Select, Textarea, TextListEditor } from "./fields";
import { defaultGoogle } from "./state";
import { usePatch, useWizard } from "./wizard-context";

type Match = "BROAD" | "PHRASE" | "EXACT";
const slots = ["custom_label_0", "custom_label_1", "custom_label_2", "custom_label_3", "custom_label_4"] as const;

/** "red shoes" => broad, "\"red shoes\"" => phrase, "[red shoes]" => exact. */
function parseKeyword(line: string): { text: string; match: Match } | null {
  const t = line.trim();
  if (!t) return null;
  if (t.startsWith("[") && t.endsWith("]")) return { text: t.slice(1, -1), match: "EXACT" };
  if (t.startsWith('"') && t.endsWith('"')) return { text: t.slice(1, -1), match: "PHRASE" };
  return { text: t, match: "BROAD" };
}
const showKeyword = (k: { text: string; match: Match }) =>
  k.match === "EXACT" ? `[${k.text}]` : k.match === "PHRASE" ? `"${k.text}"` : k.text;

export function StepGoogle() {
  const { state, options } = useWizard();
  const patch = usePatch();
  const g = state.spec.google;
  if (!g) return null;
  const set = (p: Partial<GoogleCampaignSpec>) => patch((s) => (s.google ? { ...s, google: { ...s.google, ...p } } : s));
  const accounts = options.accounts.filter((a) => a.platform === "GOOGLE");
  const pm = g.pmax;
  const se = g.search;
  const setPm = (p: Partial<NonNullable<typeof pm>>) => pm && set({ pmax: { ...pm, ...p } });
  const setSe = (p: Partial<NonNullable<typeof se>>) => se && set({ search: { ...se, ...p } });

  const pickKind = (kind: GoogleCampaignSpec["kind"]) => {
    const base = defaultGoogle(g.adAccountId);
    set({
      kind,
      pmax: kind === "PMAX" ? g.pmax ?? base.pmax : undefined,
      search: kind === "SEARCH" ? g.search ?? { finalUrl: "", keywords: [], headlines: ["", "", ""], descriptions: ["", ""] } : undefined,
      bidding: kind === "SEARCH" ? "MAXIMIZE_CONVERSIONS" : kind === "SHOPPING" ? "MANUAL_CPC" : "MAXIMIZE_CONVERSION_VALUE",
    });
  };
  const usesProducts = g.kind !== "SEARCH";
  const labelValue = g.customLabel ? options.labelSets.find((l) => l.slot === g.customLabel?.slot && l.value === g.customLabel?.value)?.id ?? "" : "";

  return (
    <div className="space-y-6">
      <h2 className="text-base font-semibold">Google setup</h2>
      {accounts.length > 1 && (
        <Field label="Ad account" path="google.adAccountId">
          <Select value={g.adAccountId} onChange={(e) => set({ adAccountId: e.target.value })}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
      )}
      <Section title="Campaign type">
        <Choice name="Google campaign type" value={g.kind} onChange={pickKind} options={[
          { value: "PMAX", title: "Performance Max", desc: "Google runs your ads across Search, Shopping, YouTube and Display." },
          { value: "SHOPPING", title: "Standard Shopping", desc: "Product ads from your Merchant Center feed, with manual control." },
          { value: "SEARCH", title: "Search", desc: "Text ads when people search for your keywords, e.g. your brand name." },
        ]} />
        {usesProducts && (
          <Field label="Which products?" hint="Choose a product set you've already pushed to Google, or leave on all products.">
            <Select value={labelValue} onChange={(e) => {
              const l = options.labelSets.find((x) => x.id === e.target.value);
              const slot = slots.find((x) => x === l?.slot);
              set({ customLabel: l && slot ? { slot, value: l.value } : undefined });
            }}>
              <option value="">All products</option>
              {options.labelSets.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.memberCount} products)</option>)}
            </Select>
          </Field>
        )}
        {usesProducts && accounts.find((a) => a.id === g.adAccountId)?.merchantCenterId == null && (
          <p className="text-xs text-warning">This Google account has no Merchant Center linked, so product ads may not work.</p>
        )}
      </Section>
      <Section title="Budget and bidding">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Per day (₹)" path="google.budgetDaily" hint={`About ${formatInr(g.budgetDaily)} a day.`}>
            <Input type="number" min={1} value={g.budgetDaily || ""} onChange={(e) => set({ budgetDaily: Number(e.target.value) })} />
          </Field>
          <Field label="Bidding" path="google.bidding">
            <Select value={g.bidding} onChange={(e) => set({ bidding: e.target.value as GoogleCampaignSpec["bidding"] })}>
              <option value="MAXIMIZE_CONVERSION_VALUE">Get the most sales value</option>
              <option value="TARGET_ROAS">Aim for a target ROAS</option>
              <option value="MAXIMIZE_CONVERSIONS">Get the most orders</option>
              <option value="TARGET_CPA">Aim for a target cost per order</option>
              {g.kind !== "PMAX" && <option value="MANUAL_CPC">Set bids myself</option>}
            </Select>
          </Field>
          {g.bidding === "TARGET_ROAS" && (
            <Field label="Target ROAS (3 = ₹3 back per ₹1)" path="google.targetRoas">
              <Input type="number" min={0.1} step={0.1} value={g.targetRoas ?? ""} onChange={(e) => set({ targetRoas: Number(e.target.value) })} />
            </Field>
          )}
          {g.bidding === "TARGET_CPA" && (
            <Field label="Target cost per order (₹)" path="google.targetCpa">
              <Input type="number" min={1} value={g.targetCpa ?? ""} onChange={(e) => set({ targetCpa: Number(e.target.value) })} />
            </Field>
          )}
          {g.kind === "SHOPPING" && (
            <Field label="Priority" hint="Higher priority campaigns win when products overlap.">
              <Select value={g.shoppingPriority ?? 0} onChange={(e) => set({ shoppingPriority: Number(e.target.value) as 0 | 1 | 2 })}>
                <option value={0}>Low</option><option value={1}>Medium</option><option value={2}>High</option>
              </Select>
            </Field>
          )}
          <Field label="Start date (optional)" path="google.startDate"><Input type="date" value={g.startDate ?? ""} onChange={(e) => set({ startDate: e.target.value || undefined })} /></Field>
          <Field label="End date (optional)" path="google.endDate"><Input type="date" value={g.endDate ?? ""} onChange={(e) => set({ endDate: e.target.value || undefined })} /></Field>
        </div>
        <p className="text-xs text-muted">Location: India. Languages: English and Hindi.</p>
      </Section>
      {g.kind === "PMAX" && pm && (
        <Section title="Ad text">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Business name" path="google.pmax.businessName"><Input maxLength={25} value={pm.businessName} onChange={(e) => setPm({ businessName: e.target.value })} /></Field>
            <Field label="Page people land on" path="google.pmax.finalUrl"><Input type="url" placeholder="https://" value={pm.finalUrl} onChange={(e) => setPm({ finalUrl: e.target.value })} /></Field>
          </div>
          <TextListEditor label="Headlines" min={3} max={15} limit={30} items={pm.headlines} path="google.pmax.headlines" onChange={(headlines) => setPm({ headlines })} />
          <TextListEditor label="Long headlines" min={1} max={5} limit={90} items={pm.longHeadlines} path="google.pmax.longHeadlines" onChange={(longHeadlines) => setPm({ longHeadlines })} />
          <TextListEditor label="Descriptions" min={2} max={5} limit={90} rows={2} items={pm.descriptions} path="google.pmax.descriptions" onChange={(descriptions) => setPm({ descriptions })}
            hint="The first description should be 60 characters or fewer." />
          <p className="text-xs text-muted">You'll pick images in the next step.</p>
        </Section>
      )}
      {g.kind === "SEARCH" && se && (
        <Section title="Search ads">
          <Field label="Page people land on" path="google.search.finalUrl"><Input type="url" placeholder="https://" value={se.finalUrl} onChange={(e) => setSe({ finalUrl: e.target.value })} /></Field>
          <Field label="Keywords (one per line)" path="google.search.keywords" hint={'Plain = broad, "in quotes" = phrase, [in brackets] = exact.'}>
            <Textarea rows={5} defaultValue={se.keywords.map(showKeyword).join("\n")}
              onBlur={(e) => setSe({ keywords: e.target.value.split("\n").map(parseKeyword).filter((k): k is { text: string; match: Match } => !!k) })} />
          </Field>
          <Field label="Words to avoid (negative keywords, one per line)">
            <Textarea rows={3} defaultValue={(se.negativeKeywords ?? []).join("\n")}
              onBlur={(e) => setSe({ negativeKeywords: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean) })} />
          </Field>
          <TextListEditor label="Headlines" min={3} max={15} limit={30} items={se.headlines} path="google.search.headlines" onChange={(headlines) => setSe({ headlines })} />
          <TextListEditor label="Descriptions" min={2} max={4} limit={90} rows={2} items={se.descriptions} path="google.search.descriptions" onChange={(descriptions) => setSe({ descriptions })} />
        </Section>
      )}
    </div>
  );
}
