import { PageHeader } from "@/components/ui/page-header";
import { NoGoogle } from "@/components/google-studio/no-google";
import { MerchantManager } from "@/components/google-studio/merchant-manager";
import { getStudioStateAction } from "@/server/google-studio/actions-search";

export const dynamic = "force-dynamic";

export default async function Page() {
  const state = await getStudioStateAction();
  return (
    <div>
      <PageHeader title="Merchant products" description="Send your products to Google Merchant Center so they can appear in Shopping ads." />
      {state.connected ? <MerchantManager state={state} /> : <NoGoogle />}
    </div>
  );
}
