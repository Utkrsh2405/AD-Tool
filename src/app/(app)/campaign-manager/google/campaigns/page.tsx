import { EntityPage } from "@/components/campaign-manager/performance/entity-page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <EntityPage sp={await searchParams} level="CAMPAIGN" fixedPlatform="GOOGLE" title="Google campaign analysis" description="Search, Shopping and Performance Max campaigns side by side." />;
}
