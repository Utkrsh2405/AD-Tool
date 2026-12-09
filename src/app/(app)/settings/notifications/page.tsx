import type { Metadata } from "next";
import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { getHub } from "@/server/integrations-hub/store";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { WA_TYPES } from "@/lib/integrations-hub/catalog";

export const metadata: Metadata = { title: "Notification settings" };
export const dynamic = "force-dynamic";

export default async function NotificationSettingsPage() {
  const ctx = await requireOrgContext();
  const { whatsapp } = await getHub(ctx.orgId);
  const waOn = whatsapp.optInAlerts || whatsapp.optInDigests;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader title="Notification settings" description="Where alerts go. In-app alerts always appear in your notification centre." />
      <Card className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">In the app</h2>
          <Badge tone="success">On</Badge>
        </div>
        <p className="text-sm text-muted">Kinds of alert: {WA_TYPES.map((t) => t.label).join(", ")}.</p>
        <Link href="/notifications" className={buttonClass("secondary")}>Open notification centre</Link>
      </Card>
      <Card className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">WhatsApp</h2>
          <Badge tone={waOn ? "warning" : "neutral"}>{waOn ? "Saved, not sending yet" : "Off"}</Badge>
        </div>
        <p className="text-sm text-muted">Nothing is sent on WhatsApp until a provider is connected.</p>
        <Link href="/settings/whatsapp" className={buttonClass("secondary")}>Set up WhatsApp</Link>
      </Card>
    </div>
  );
}
