"use client";
import Link from "next/link";
import { CAMPAIGN_TEMPLATES } from "@/lib/campaigns/templates";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Field, Section } from "./fields";
import { defaultGoogle, defaultMeta } from "./state";
import { useWizard, usePatch } from "./wizard-context";

export function StepGoal() {
  const { state, options } = useWizard();
  const patch = usePatch();
  const { spec } = state;
  const metaAcc = options.accounts.find((a) => a.platform === "META");
  const googleAcc = options.accounts.find((a) => a.platform === "GOOGLE");

  const togglePlatform = (p: "meta" | "google", on: boolean) =>
    patch((s) => {
      if (!on) return { ...s, [p]: undefined };
      if (p === "meta" && metaAcc) return { ...s, meta: s.meta ?? defaultMeta(metaAcc.id) };
      if (p === "google" && googleAcc) return { ...s, google: s.google ?? defaultGoogle(googleAcc.id) };
      return s;
    });

  const applyTemplate = (key: string) => {
    const t = CAMPAIGN_TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    if ((spec.template || spec.meta || spec.google) && spec.template !== undefined && !window.confirm("Switching template replaces the budget, bidding and platform settings you have entered. Your name and creatives are kept. Continue?")) return;
    patch((s) => ({
      ...s,
      template: t.key,
      name: s.name || t.name,
      meta: t.platforms.includes("META") && metaAcc ? { ...defaultMeta(metaAcc.id), ...t.spec.meta, adAccountId: metaAcc.id, creatives: s.meta?.creatives ?? [] } : t.platforms.includes("META") ? s.meta : undefined,
      google: t.platforms.includes("GOOGLE") && googleAcc ? { ...defaultGoogle(googleAcc.id), ...t.spec.google, adAccountId: googleAcc.id } : t.platforms.includes("GOOGLE") ? s.google : undefined,
    }));
  };

  const platformCard = (p: "meta" | "google", title: string, desc: string, available: boolean) => {
    const on = !!spec[p];
    return (
      <button
        type="button" role="checkbox" aria-checked={on} disabled={!available}
        onClick={() => togglePlatform(p, !on)}
        className={cn("rounded-lg border p-3 text-left text-sm transition disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
          on ? "border-accent bg-accent/5" : "border-border hover:bg-surface2")}
      >
        <span className="block font-medium">{title} {on && "(selected)"}</span>
        <span className="block text-xs text-muted">{available ? desc : "Not connected yet"}</span>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <Section title="What are you launching?">
        <Field label="Campaign name" path="name" hint="Used on both platforms and in your tracking links.">
          <Input value={spec.name} placeholder="e.g. Diwali Sale 2026" onChange={(e) => patch((s) => ({ ...s, name: e.target.value }))} />
        </Field>
      </Section>
      <Section title="Start from a template (optional)">
        <div className="grid gap-2 sm:grid-cols-2">
          {CAMPAIGN_TEMPLATES.map((t) => (
            <button key={t.key} type="button" onClick={() => applyTemplate(t.key)}
              className={cn("rounded-lg border p-3 text-left text-sm transition hover:bg-surface2", spec.template === t.key ? "border-accent bg-accent/5" : "border-border")}>
              <span className="block font-medium">{t.name}</span>
              <span className="block text-xs text-muted">{t.description}</span>
              <span className="mt-1 block text-[11px] text-muted">{t.platforms.map((p) => (p === "META" ? "Meta" : "Google")).join(" + ")}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Where should it run?">
        <div className="grid gap-2 sm:grid-cols-2">
          {platformCard("meta", "Meta (Facebook + Instagram)", "Sales campaigns, Advantage+ Shopping, catalog ads", !!metaAcc)}
          {platformCard("google", "Google Ads", "Performance Max, Shopping, Search", !!googleAcc)}
        </div>
        {(!metaAcc || !googleAcc) && (
          <p className="text-xs text-muted">Missing a platform? <Link href="/settings/connections" className="text-accent underline">Connect it in Settings</Link>.</p>
        )}
        {!spec.meta && !spec.google && <p className="text-xs text-muted">Pick at least one platform to continue.</p>}
      </Section>
      <p className="rounded-lg border border-border bg-border/20 p-3 text-xs text-muted">
        Nothing goes live from this wizard unless you say so. Everything is created paused by default and you confirm a final review first.
      </p>
    </div>
  );
}
