import { PageHeader } from "@/components/ui/page-header";
import { NoGoogle } from "@/components/google-studio/no-google";
import { ShoppingBuilder } from "@/components/google-studio/shopping-builder";
import { getStudioStateAction } from "@/server/google-studio/actions-search";

export const dynamic = "force-dynamic";

export default async function Page() {
  const state = await getStudioStateAction();
  return (
    <div>
      <PageHeader title="Shopping & Performance Max" description="Show your products with photos and prices across Google. Created paused first." />
      {state.connected ? <ShoppingBuilder state={state} /> : <NoGoogle />}
    </div>
  );
}
