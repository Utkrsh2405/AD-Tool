import { Lock } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";

export default function Page() {
  return (
    <div>
      <PageHeader title="Offline Audiences" description="Turn in-store customers into ad audiences." actions={<Badge tone="locked">Premium</Badge>} />
      <Card className="max-w-xl">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-warning/10 text-warning"><Lock size={20} aria-hidden /></div>
        <h2 className="font-semibold">Locked: part of a premium plan</h2>
        <p className="mt-1 text-sm text-muted">With Offline Audiences you would upload a list of in-store buyers so Meta and Google can find similar people or leave existing buyers out of campaigns. Lists are privacy-protected before upload.</p>
        <p className="mt-2 text-sm text-muted">This feature is not available on your plan, so there is nothing to upload here.</p>
      </Card>
    </div>
  );
}
