import { PageHeader } from "@/components/ui/page-header";
import { NoGoogle } from "@/components/google-studio/no-google";
import { SearchBuilder } from "@/components/google-studio/search-builder";
import { getStudioStateAction } from "@/server/google-studio/actions-search";

export const dynamic = "force-dynamic";

export default async function Page() {
  const state = await getStudioStateAction();
  return (
    <div>
      <PageHeader title="Search campaign builder" description="Show your ads when people search Google for what you sell. Everything is created paused first." />
      {state.connected ? <SearchBuilder state={state} /> : <NoGoogle />}
    </div>
  );
}
