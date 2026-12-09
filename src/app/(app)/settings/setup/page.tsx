import { getAppOrigin } from "@/server/url";
import Link from "next/link";
import { CheckCircle2, CircleAlert, Rocket } from "lucide-react";
import { requireOrgContext } from "@/server/session";
import { checkDatabase, checkRedis, getPlatformSetupStatus, isLocalUrl } from "@/server/setup-status";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { DemoDataCard } from "@/components/demo/demo-data-card";
import { CopyChip } from "@/components/setup/copy-button";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

function Row({ ok, label, hint }: { ok: boolean; label: string; hint?: React.ReactNode }) {
  const Icon = ok ? CheckCircle2 : CircleAlert;
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icon size={18} className={cn("mt-0.5 shrink-0", ok ? "text-success" : "text-warning")} aria-hidden />
      <div className="min-w-0 text-sm">
        <div className="font-medium">{label}</div>
        {hint && <div className="text-muted">{hint}</div>}
      </div>
    </li>
  );
}

export default async function HealthPage() {
  await requireOrgContext();
  const [dbOk, redisOk] = await Promise.all([checkDatabase(), checkRedis()]);
  const appUrl = await getAppOrigin();
  const local = isLocalUrl(appUrl);
  const appUrlEnv = process.env.APP_URL?.trim() || null;
  const onVercel = !!process.env.VERCEL;
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageHeader
        title="Health & demo"
        description="Check that AdPilot itself is running, or try it with sample data."
        actions={<Link href="/settings/connections" className={buttonClass("primary")}>Connect accounts →</Link>}
      />

      <section id="demo" className="scroll-mt-20 space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Rocket size={15} className="text-accent" />Sample data</h2>
        <DemoDataCard />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">System checks</h2>
        <Card className="py-2">
          <ul className="divide-y divide-border">
            <Row ok={dbOk} label="Database" hint={dbOk ? "Working." : "We cannot reach the database. Start Postgres, then refresh this page."} />
            <Row
              ok={redisOk}
              label="Background worker"
              hint={redisOk ? "Syncs can run in the background." : <>The queue (Redis) is not running, so syncs will wait. Start Redis, then run <CopyChip value="npm run worker" /> in a second terminal.</>}
            />
            <Row
              ok={true}
              label="App address"
              hint={<>{appUrl}{local ? " (this computer only). That is fine for connecting Shopify and Meta with a token. Google sign-in uses this exact address." : ""}</>}
            />
            {appUrlEnv && (
              <Row
                ok={!(onVercel && local)}
                label="APP_URL setting"
                hint={<>APP_URL is set to {appUrlEnv}. {onVercel && local ? "That is a localhost address on Vercel, so sign-in and connect links will point at your own computer. " : ""}{"This is set in your environment and wins over everything — remove it on Vercel so your domain is detected automatically."}</>}
              />
            )}
          </ul>
        </Card>
      </section>
    </div>
  );
}
