import { Card } from "@/components/ui/card";

export function GoogleHowTo({ slot, value }: { slot: string; value: string }) {
  const n = slot.replace("custom_label_", "Custom label ");
  return (
    <Card className="space-y-2 text-sm">
      <h3 className="font-medium">Use this in Google Performance Max</h3>
      <p className="text-muted">We tag matching products in Merchant Center with:</p>
      <p><code className="rounded bg-border/50 px-1.5 py-0.5">{slot} = {value}</code></p>
      <ol className="list-decimal space-y-1 pl-5 text-muted">
        <li>In Google Ads, open your Performance Max campaign and its asset group.</li>
        <li>Under Listing groups, click Edit, then Subdivide all products.</li>
        <li>Choose <strong>{n}</strong> and keep only the value <strong>{value}</strong>. Exclude the rest, or give them a lower bid.</li>
        <li>Save. Products that go out of stock lose the label automatically and stop getting spend.</li>
      </ol>
      <p className="text-xs text-muted">Labels can take a few hours to show up in Google Ads.</p>
    </Card>
  );
}

export function MetaHowTo({ setName }: { setName: string }) {
  return (
    <Card className="space-y-2 text-sm">
      <h3 className="font-medium">Use this in a Meta catalog ad</h3>
      <ol className="list-decimal space-y-1 pl-5 text-muted">
        <li>In Ads Manager, create a Sales campaign with Advantage+ catalog ads.</li>
        <li>At ad set level, pick your catalog and choose the product set <strong>{setName}</strong>.</li>
        <li>Publish. When stock runs out the product leaves the set, so it stops getting spend.</li>
      </ol>
    </Card>
  );
}
