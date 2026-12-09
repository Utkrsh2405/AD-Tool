import Link from "next/link";
import { requireOrgContext } from "@/server/session";
import { PageHeader } from "@/components/ui/page-header";
import { PpmChat } from "@/components/ppm-agent/ppm-chat";

export const dynamic = "force-dynamic";
export const metadata = { title: "PPM Agent" };

export default async function PpmAgentChatPage() {
  await requireOrgContext();
  return (
    <div>
      <PageHeader title="PPM Agent" description="Ask simple questions about your product ad numbers and get answers from your own data." />
      <PpmChat />
      <p className="mt-6 text-center text-xs text-muted">Want a push, pause or watch list? Try the <Link href="/product-intelligence/ppm-agent" className="underline">product review</Link>.</p>
    </div>
  );
}
