import Link from "next/link";
import { CheckCircle2, Circle, FlaskConical } from "lucide-react";
import { db } from "@/server/db";
import { isDemoConnection } from "@/server/demo/guard";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { buttonClass } from "@/components/ui/button";
import { DemoCta } from "./demo-cta";

export interface SetupState {
  demo: boolean;
  store: boolean;
  ads: boolean;
  targets: boolean;
  broken: boolean;
}

export async function loadSetupState(orgId: string): Promise<SetupState> {
  const [conns, targets] = await Promise.all([
    db.connection.findMany({ where: { orgId }, select: { platform: true, status: true, config: true } }),
    db.target.count({ where: { orgId } }),
  ]);
  const real = conns.filter((c) => !isDemoConnection(c));
  const ok = (c: { status: string }) => c.status === "ACTIVE";
  return {
    demo: conns.some((c) => isDemoConnection(c)),
    store: conns.some((c) => c.platform === "SHOPIFY" && ok(c)),
    ads: conns.some((c) => (c.platform === "META" || c.platform === "GOOGLE") && ok(c)),
    targets: targets > 0,
    broken: real.some((c) => c.status === "NEEDS_REAUTH" || c.status === "ERROR"),
  };
}

/** Subtle strip shown whenever sample data is on screen. */
export function DemoRibbon() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
      <FlaskConical size={15} className="shrink-0 text-warning" aria-hidden />
      <span className="font-medium text-warning">Demo data</span>
      <span className="text-muted">These are sample numbers. No real ad account is touched.</span>
      <Link href="/settings/connections" className="ml-auto text-xs font-medium text-accent hover:underline">Connect your real accounts</Link>
    </div>
  );
}

/** First-run checklist. Hidden once everything is done or while sample data is active. */
export function OnboardingCard({ s }: { s: SetupState }) {
  if (s.demo) return null;
  const steps = [
    { done: s.store, label: "Connect your Shopify store", hint: "So orders and sales show up.", href: "/settings/connections", cta: "Connect store" },
    { done: s.ads, label: "Connect Meta or Google Ads", hint: "So spend and ROAS show up.", href: "/settings/connections", cta: "Connect ads" },
    { done: s.targets, label: "Set your monthly targets", hint: "So you can see if you are on pace.", href: "/settings/targets", cta: "Set targets" },
  ];
  const done = steps.filter((x) => x.done).length;
  if (done === steps.length) return null;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{done === 0 ? "Welcome. Let us get you set up" : "Almost there"}</h2>
          <p className="text-sm text-muted">Three quick steps. You can also look around first with sample data.</p>
        </div>
        <DemoCta variant="secondary" />
      </div>
      <div><p className="mb-1 text-xs text-muted">{done} of {steps.length} done</p><Progress value={(done / steps.length) * 100} /></div>
      <ol className="divide-y divide-border">
        {steps.map((st) => (
          <li key={st.label} className="flex flex-wrap items-center gap-3 py-2.5">
            {st.done ? <CheckCircle2 size={18} className="shrink-0 text-success" aria-hidden /> : <Circle size={18} className="shrink-0 text-muted" aria-hidden />}
            <div className="min-w-0 flex-1">
              <p className={st.done ? "text-sm text-muted line-through" : "text-sm font-medium"}>{st.label}</p>
              {!st.done && <p className="text-xs text-muted">{st.hint}</p>}
            </div>
            {!st.done && <Link href={st.href} className={buttonClass("secondary", "px-3 py-1.5")}>{st.cta}</Link>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
