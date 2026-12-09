import { SoonPage } from "@/components/campaign-manager/performance/notes";

export default function Page() {
  return (
    <SoonPage
      title="Search term analysis"
      description="See the exact words people typed before clicking your Google ads."
      need={[
        "A daily search term report sync from Google Ads.",
        "A table to store search term rows, which can be large, so it needs paging and a retention limit.",
      ]}
    />
  );
}
