import { PageHeader } from "@/components/ui/page-header";
import { NoGoogle } from "@/components/google-studio/no-google";
import { AudiencesManager } from "@/components/google-studio/audiences-manager";
import { getStudioStateAction } from "@/server/google-studio/actions-search";

export const dynamic = "force-dynamic";

export default async function Page() {
  const state = await getStudioStateAction();
  return (
    <div>
      <PageHeader title="Audiences" description="Reach people who visited your site, or upload your past customers so Google can find similar people." />
      {state.connected ? <AudiencesManager state={state} /> : <NoGoogle />}
    </div>
  );
}
