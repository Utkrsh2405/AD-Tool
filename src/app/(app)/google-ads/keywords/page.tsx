import { PageHeader } from "@/components/ui/page-header";
import { NoGoogle } from "@/components/google-studio/no-google";
import { KeywordLibrary } from "@/components/google-studio/keyword-library";
import { getStudioStateAction } from "@/server/google-studio/actions-search";

export const dynamic = "force-dynamic";

export default async function Page() {
  const state = await getStudioStateAction();
  return (
    <div>
      <PageHeader title="Keywords & negatives" description="Save keyword lists and lists of words to block. Reuse them in any campaign." />
      {state.connected ? <KeywordLibrary state={state} /> : <NoGoogle />}
    </div>
  );
}
