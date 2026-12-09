"use client";
import { useState } from "react";
import { Facebook, Globe, ShoppingBag, UsersRound } from "lucide-react";
import { Tabs } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { AudienceList } from "./audience-list";
import { CustomerUpload } from "./customer-upload";
import { CatalogAudienceForm, EngagementAudienceForm, WebsiteAudienceForm } from "./rule-audience-forms";
import { LookalikeCreator } from "./lookalike-creator";
import { SavedAudiences } from "./saved-audiences";

type Kind = "customers" | "website" | "engaged" | "catalog";
const CARDS: { id: Kind; title: string; desc: string; icon: typeof Globe }[] = [
  { id: "customers", title: "Your existing customers", desc: "Upload a list or pick from Shopify.", icon: UsersRound },
  { id: "website", title: "Website visitors", desc: "People who visited your store.", icon: Globe },
  { id: "engaged", title: "Engaged people", desc: "Instagram, Facebook, videos, lead forms.", icon: Facebook },
  { id: "catalog", title: "Shoppers from your catalog", desc: "Looked or added, but did not buy.", icon: ShoppingBag },
];

export function AudiencesHub({ accountId, simulated, canEdit, canAdmin, pixelId, pageId, catalogs }: {
  accountId: string; simulated: boolean; canEdit: boolean; canAdmin: boolean; pixelId: string; pageId: string; catalogs: { id: string; name: string }[];
}) {
  const [tab, setTab] = useState("all");
  const [kind, setKind] = useState<Kind | null>(null);
  const [bump, setBump] = useState(0);
  const done = () => { setBump((n) => n + 1); setKind(null); setTab("all"); };
  return (
    <div className="space-y-4">
      <Tabs label="Audience sections" value={tab} onChange={setTab} items={[
        { id: "all", label: "All audiences" }, { id: "create", label: "Create" }, { id: "lookalike", label: "Lookalikes" }, { id: "saved", label: "Saved audiences" },
      ]} />
      <div role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "all" && <AudienceList accountId={accountId} canAdmin={canAdmin} reloadKey={bump} onCreate={() => setTab("create")} />}
        {tab === "create" && (canEdit ? (
          <div className="space-y-4">
            <div role="group" aria-label="What kind of audience?" className="grid gap-3 sm:grid-cols-2">
              {CARDS.map((c) => (
                <button key={c.id} type="button" aria-pressed={kind === c.id} onClick={() => setKind(c.id)}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${kind === c.id ? "border-accent bg-accent/5" : "border-border bg-card hover:bg-surface2"}`}>
                  <span className="rounded-lg bg-accent/10 p-2 text-accent" aria-hidden><c.icon size={16} /></span>
                  <span><span className="block text-sm font-medium">{c.title}</span><span className="block text-xs text-muted">{c.desc}</span></span>
                </button>
              ))}
            </div>
            {kind === "customers" && <CustomerUpload accountId={accountId} simulated={simulated} onDone={done} />}
            {kind === "website" && <WebsiteAudienceForm accountId={accountId} simulated={simulated} pixelId={pixelId} onDone={done} />}
            {kind === "engaged" && <EngagementAudienceForm accountId={accountId} simulated={simulated} pageId={pageId} onDone={done} />}
            {kind === "catalog" && <CatalogAudienceForm accountId={accountId} simulated={simulated} catalogs={catalogs} onDone={done} />}
            {!kind && <p className="text-sm text-muted">Pick one of the four options to begin. Nothing is created until you review and confirm.</p>}
          </div>
        ) : <p className="text-sm text-muted">Creating audiences needs the Marketer role or higher.</p>)}
        {tab === "lookalike" && (canEdit ? <LookalikeCreator accountId={accountId} simulated={simulated} reloadKey={bump} onDone={done} /> : <p className="text-sm text-muted">Creating lookalikes needs the Marketer role or higher.</p>)}
        {tab === "saved" && <SavedAudiences accountId={accountId} simulated={simulated} canEdit={canEdit} />}
      </div>
      {tab === "all" && canEdit && <div className="flex justify-end"><Button variant="secondary" onClick={() => setTab("create")}>Create an audience</Button></div>}
    </div>
  );
}
