"use client";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "./fields";
import { slugify } from "./friendly";
import type { CatalogOption, TargetInput } from "./types";

const SLOTS = [0, 1, 2, 3, 4].map((n) => `custom_label_${n}`);

export function firstFreeSlot(used: string[], taken: string[] = []) {
  return SLOTS.find((s) => !used.includes(s) && !taken.includes(s)) ?? SLOTS[0]!;
}

function Missing({ name }: { name: string }) {
  return (
    <p className="text-sm text-muted">
      No {name} catalog is connected yet.{" "}
      <Link href="/settings/connections" className="text-accent underline">Connect {name} first</Link>
    </p>
  );
}

export function TargetPicker({
  catalogs, value, onChange, setName, suggestedValue,
}: { catalogs: CatalogOption[]; value: TargetInput[]; onChange: (t: TargetInput[]) => void; setName: string; suggestedValue?: string }) {
  const find = (id: string) => value.find((t) => t.catalogId === id);
  const toggle = (c: CatalogOption, on: boolean) => {
    if (!on) return onChange(value.filter((t) => t.catalogId !== c.id));
    if (c.platform === "META") return onChange([...value, { catalogId: c.id }]);
    const taken = value.map((t) => t.googleCustomLabel ?? "");
    onChange([...value, { catalogId: c.id, googleCustomLabel: firstFreeSlot(c.usedSlots, taken), googleLabelValue: slugify(suggestedValue || setName) || "my_set" }]);
  };
  const patch = (id: string, p: Partial<TargetInput>) => onChange(value.map((t) => (t.catalogId === id ? { ...t, ...p } : t)));

  const section = (platform: "META" | "GOOGLE", title: string, blurb: string) => {
    const list = catalogs.filter((c) => c.platform === platform);
    return (
      <Card className="space-y-3">
        <div>
          <h3 className="font-medium">{title}</h3>
          <p className="text-sm text-muted">{blurb}</p>
        </div>
        {list.length === 0 && <Missing name={platform === "META" ? "Meta" : "Google"} />}
        {list.map((c) => {
          const t = find(c.id);
          return (
            <div key={c.id} className="space-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-[hsl(var(--accent))]" checked={!!t} onChange={(e) => toggle(c, e.target.checked)} />
                <span>{c.name}</span>
              </label>
              {t && platform === "GOOGLE" && (
                <div className="ml-6 grid gap-2 sm:grid-cols-2">
                  <label className="space-y-1 text-xs text-muted">Label slot
                    <Select className="w-full" value={t.googleCustomLabel} onChange={(e) => patch(c.id, { googleCustomLabel: e.target.value })}>
                      {SLOTS.map((s) => (
                        <option key={s} value={s}>{s.replace("custom_label_", "Custom label ")}{c.usedSlots.includes(s) ? " (in use)" : ""}</option>
                      ))}
                    </Select>
                  </label>
                  <label className="space-y-1 text-xs text-muted">Label name
                    <Input value={t.googleLabelValue ?? ""} onChange={(e) => patch(c.id, { googleLabelValue: e.target.value })} onBlur={(e) => patch(c.id, { googleLabelValue: slugify(e.target.value) })} placeholder="bestsellers_in_stock" />
                  </label>
                  {c.usedSlots.includes(t.googleCustomLabel ?? "") && (
                    <p className="text-xs text-muted sm:col-span-2">This slot is shared with another set. If a product is in both, the set with the higher priority wins.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </Card>
    );
  };

  return (
    <div className="space-y-3">
      {section("META", "Meta (Facebook and Instagram)", "Creates this product set in your Commerce Manager catalog, ready for Advantage+ catalog ads.")}
      {section("GOOGLE", "Google Merchant Center", "Tags matching products with a custom label so you can split them in Performance Max.")}
    </div>
  );
}
