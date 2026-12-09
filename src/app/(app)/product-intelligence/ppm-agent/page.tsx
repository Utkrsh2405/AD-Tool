import { requireOrgContext } from "@/server/session";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { PpmAgentView } from "@/components/ppm-agent/ppm-agent-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "PPM Agent | Product Intelligence" };

export default async function PpmAgentPage() {
  await requireOrgContext();
  return (
    <div>
      <PageHeader title="PPM Agent" description="A plain-English review of which products to push, pause or watch, based on your own ad and sales numbers." />
      <PpmAgentView />
      <p className="mt-6 text-center text-xs text-muted">Have a specific question? <Link href="/ppm-agent" className="underline">Ask the PPM agent in chat</Link>.</p>
    </div>
  );
}
