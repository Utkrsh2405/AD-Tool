import { EntityPage } from "@/components/campaign-manager/performance/entity-page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <EntityPage sp={await searchParams} level="AD" fixedPlatform="GOOGLE" title="Google ad performance" description="How each Google ad or asset group performs." />;
}
