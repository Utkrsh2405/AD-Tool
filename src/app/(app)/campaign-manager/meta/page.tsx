import { EntityPage } from "@/components/campaign-manager/performance/entity-page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <EntityPage sp={await searchParams} level="CAMPAIGN" fixedPlatform="META" title="Meta analysis" description="Your Facebook and Instagram campaigns, with sales matched from your store." />;
}
