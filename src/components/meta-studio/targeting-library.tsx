"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { formatNumberIndian } from "@/lib/format";
import { readBasket, writeBasket, type BasketItem } from "./basket";
import { TargetingPicker } from "./targeting-picker";

export function TargetingLibrary({ accountId, canEdit }: { accountId: string; canEdit: boolean }) {
  const [basket, setBasket] = useState<BasketItem[]>([]);
  useEffect(() => { setBasket(readBasket()); }, []);
  const save = (b: BasketItem[]) => { setBasket(b); writeBasket(b); };

  async function copy() {
    const text = basket.map((b) => `${b.name}${b.size ? ` (${formatNumberIndian(b.size)})` : ""}`).join("\n");
    try { await navigator.clipboard.writeText(text); toast.success("Copied the list."); } catch { toast.error("Your browser blocked copying. Select the text and copy it by hand."); }
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Card className="space-y-3 p-4 sm:p-5">
        <div>
          <h2 className="text-base font-semibold">Targeting library</h2>
          <p className="text-sm text-muted">Search interests, behaviours, places and languages to see how many people each one covers. Numbers are estimates of people on Meta in India.</p>
        </div>
        <TargetingPicker accountId={accountId} actionLabel="Save"
          selectedIds={basket.map((b) => b.id)}
          onPick={(o, t) => { save([...basket, { id: o.id, name: o.name, type: t, geoType: o.geoType, size: o.audienceSize }]); toast.success(`Saved "${o.name}" to your basket.`); }} />
      </Card>
      <aside>
        <Card className="space-y-3 p-4">
          <h3 className="text-sm font-semibold">Your basket</h3>
          {basket.length === 0 ? <p className="text-sm text-muted">Save things you like and bring them into a campaign in one click.</p> : (
            <ul className="divide-y divide-border">
              {basket.map((b) => (
                <li key={`${b.type}-${b.id}`} className="flex items-center gap-2 py-1.5 text-sm">
                  <span className="min-w-0 flex-1"><span className="block truncate">{b.name}</span><span className="block text-xs text-muted">{b.geoType ?? b.type}{b.size ? ` · ${formatNumberIndian(b.size)}` : ""}</span></span>
                  <Button variant="ghost" aria-label={`Remove ${b.name}`} onClick={() => save(basket.filter((x) => !(x.id === b.id && x.type === b.type)))}><Trash2 size={14} aria-hidden /></Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-2">
            <Button variant="secondary" disabled={basket.length === 0} onClick={copy}><Copy size={14} aria-hidden /> Copy list</Button>
            {canEdit && <Link href="/meta-ads/campaign?basket=1" aria-disabled={basket.length === 0} className={buttonClass("primary", basket.length === 0 ? "pointer-events-none opacity-50" : "")}>Use in a campaign</Link>}
          </div>
        </Card>
      </aside>
    </div>
  );
}
