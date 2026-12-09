import { SoonPage } from "@/components/campaign-manager/performance/notes";

export default function Page() {
  return (
    <SoonPage
      title="Keyword analysis"
      description="See which Google keywords bring orders and which waste spend."
      need={[
        "A daily keyword performance sync from Google Ads (spend, clicks, orders per keyword).",
        "A table to store keyword rows. Today we only keep campaign, ad set and ad numbers.",
      ]}
    />
  );
}
