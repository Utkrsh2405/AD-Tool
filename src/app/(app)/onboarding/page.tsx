import { getAppOrigin } from "@/server/url";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Check, PartyPopper } from "lucide-react";
import { hasRole } from "@/server/rbac";
import { getConnectHubStatus } from "@/server/connect/status";
import { ConnectHub } from "@/components/connect/connect-hub";
import { getPlatformSetupStatus } from "@/server/setup-status";
import { requireOrgContext } from "@/server/session";
import { db } from "@/server/db";
import { Card } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { SyncPanel } from "@/components/sync-progress";
import { PLATFORM_LABEL } from "@/lib/utils";
import { finishOnboarding, saveOrgSettings, setPrimaryAdAccount } from "../settings/connections/actions";

export const dynamic = "force-dynamic";

const STEPS = ["Connect", "Confirm", "First sync", "Done"];


export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ error?: string; step?: string; connected?: string; connect?: string }> }) {
  const ctx = await requireOrgContext();
  const sp = await searchParams;

  const [org, conns, accounts] = await Promise.all([
    db.organization.findUniqueOrThrow({
      where: { id: ctx.orgId },
      select: { onboardingDone: true, currency: true, timezone: true, gstRatePct: true, indianNumbering: true },
    }),
    // Safe columns only: never select token fields.
    db.connection.findMany({
      where: { orgId: ctx.orgId },
      select: { id: true, platform: true, status: true, displayName: true },
    }),
    db.adAccount.findMany({
      where: { orgId: ctx.orgId },
      select: { id: true, platform: true, name: true, externalId: true, isPrimary: true, pixelId: true, merchantCenterId: true, pageId: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const catalogs = await db.catalog.findMany({
    where: { connection: { orgId: ctx.orgId } },
    select: { platform: true, name: true },
  });

  const hub = await getConnectHubStatus(ctx.orgId);
  const by = (p: "SHOPIFY" | "META" | "GOOGLE") => conns.find((c) => c.platform === p);
  const shopify = by("SHOPIFY");
  const shopifyOk = shopify?.status === "ACTIVE";
  if (org.onboardingDone && !sp.step) {
    // Keep connect feedback (success or error) visible after onboarding is done.
    if (sp.error || sp.connected || sp.connect) redirect(`/settings/connections?${sp.connect ? `connect=${encodeURIComponent(sp.connect)}&` : ""}${sp.error ? `error=${encodeURIComponent(sp.error)}` : `connected=${encodeURIComponent(sp.connected ?? "")}`}`);
    redirect("/overview");
  }

  const requested = Number(sp.step) || 0;
  let step = 1;
  if (shopifyOk) step = requested >= 2 && requested <= 4 ? requested : 2;
  if (!shopifyOk && requested === 0 && org.onboardingDone) step = 4;
  if (step === 4 && !org.onboardingDone && requested !== 4) step = 2;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">Let&apos;s set up AdPilot</h1>
        <Progress value={(step / STEPS.length) * 100} />
        <ol className="flex justify-between text-xs text-muted">
          {STEPS.map((s, i) => (
            <li key={s} className={i + 1 === step ? "font-medium text-fg" : ""}>{i + 1}. {s}</li>
          ))}
        </ol>
      </div>

      {step === 1 && (
        <section className="space-y-4">
          <p className="text-sm text-muted">Connect your store first. Meta and Google are optional and can be added any time.</p>
          <ConnectHub appUrl={await getAppOrigin()} platforms={hub.platforms} hasDemo={hub.hasDemo} isAdmin={hasRole(ctx.role, "ADMIN")} compact initialConnect={sp.connect} initialError={sp.error} />
          <div className="flex items-center justify-between text-xs text-muted">
            <span>No store yet? <Link href="/settings/setup#demo" className="text-accent hover:underline">Try sample data</Link>.</span>
            {hub.hasDemo && <Link href="/onboarding?step=2" className="font-medium text-accent hover:underline">Continue with sample data</Link>}
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="space-y-4">
          {(["META", "GOOGLE"] as const).map((p) => {
            const list = accounts.filter((a) => a.platform === p);
            const primary = list.find((a) => a.isPrimary) ?? list[0];
            return (
              <Card key={p} className="space-y-3">
                <h3 className="font-semibold">{PLATFORM_LABEL[p]}</h3>
                {!by(p) && (
                  <div className="space-y-2">
                    <p className="text-sm text-muted">Optional. You can connect this later from Connect accounts.</p>
                    <Link href={`/settings/connections?connect=${p === "META" ? "meta" : "google"}`} className={buttonClass("secondary")}>Connect {PLATFORM_LABEL[p]}</Link>
                  </div>
                )}
                {by(p) && list.length === 0 && <p className="text-sm text-muted">No ad accounts found yet. They appear once discovery finishes.</p>}
                {list.map((a) => (
                  <form key={a.id} action={setPrimaryAdAccount} className="flex items-center justify-between gap-3 text-sm">
                    <input type="hidden" name="adAccountId" value={a.id} />
                    <span className="min-w-0 truncate">{a.name} <span className="text-muted">{a.externalId}</span></span>
                    {a.id === primary?.id ? <span className="text-xs font-medium text-accent">Primary</span> : <Button variant="ghost" type="submit">Make primary</Button>}
                  </form>
                ))}
                {primary && (
                  <ul className="space-y-1 text-sm text-muted">
                    {p === "META" && <Tick ok={!!primary.pixelId} label="Tracking pixel (counts purchases from your ads)" />}
                    {p === "META" && <Tick ok={catalogs.some((c) => c.platform === "META")} label="Product catalog" />}
                    {p === "GOOGLE" && <Tick ok={!!primary.merchantCenterId} label="Merchant Center (your product feed)" />}
                  </ul>
                )}
              </Card>
            );
          })}
          <Card>
            <form
              action={async (fd: FormData) => {
                "use server";
                await saveOrgSettings(fd);
                redirect("/onboarding?step=3");
              }}
              className="space-y-3 text-sm"
            >
              <h3 className="font-semibold">Your business settings</h3>
              <div className="flex justify-between"><span>Currency</span><span className="text-muted">{org.currency} (₹)</span></div>
              <div className="flex justify-between"><span>Timezone</span><span className="text-muted">IST (Asia/Kolkata)</span></div>
              <label className="flex justify-between"><span>Add 18% GST to ad spend</span><input type="checkbox" className="accent-[hsl(var(--accent))]" name="gst" defaultChecked={Number(org.gstRatePct) > 0} /></label>
              <label className="flex justify-between"><span>Show numbers in lakh / crore</span><input type="checkbox" className="accent-[hsl(var(--accent))]" name="indianNumbering" defaultChecked={org.indianNumbering} /></label>
              <Button type="submit">Save and continue</Button>
            </form>
          </Card>
          <Link href="/onboarding?step=3" className={buttonClass("secondary")}>Skip, keep defaults</Link>
        </section>
      )}

      {step === 3 && (
        <section className="space-y-4">
          <Card><SyncPanel autoAdvanceTo="/onboarding?step=4" /></Card>
          <p className="text-xs text-muted">This can take a few minutes for older stores. You can continue while it finishes; we will move on by ourselves when it is done.</p>
          <Link href="/onboarding?step=4" className={buttonClass("primary")}>Continue</Link>
        </section>
      )}

      {step === 4 && (
        <Card className="space-y-3 py-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success/15 text-success"><PartyPopper size={22} /></div>
          <h2 className="text-lg font-semibold">You&apos;re all set</h2>
          <p className="text-sm text-muted">Your numbers will keep updating on their own. Next: see your profit on the Overview.</p>
          {org.onboardingDone ? (
            <Link href="/overview" className={buttonClass("primary")}>Go to Overview</Link>
          ) : (
            <form action={async () => { "use server"; await finishOnboarding(); redirect("/overview"); }}>
              <Button type="submit">Finish and open Overview</Button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}

function Tick({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <Check size={14} className={ok ? "text-success" : "text-border"} />
      {label}
    </li>
  );
}
