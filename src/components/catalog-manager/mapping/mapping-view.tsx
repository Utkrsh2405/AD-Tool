"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Boxes } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { ChannelPanel } from "@/components/catalog-manager/feeds/channel-panel";
import { ColumnMapper } from "@/components/catalog-manager/feeds/column-mapper";
import type { FeedConfig, PipelineResult } from "@/lib/feeds/types";
import { previewFeed } from "@/server/feeds/actions";
import { RulesEditor } from "./rules-editor";

const TABS = [
  { id: "attributes", label: "Map attributes" },
  { id: "rules", label: "Define attribute rules" },
  { id: "google", label: "Google" },
  { id: "meta", label: "Meta" },
];

export function MappingView({ feeds, feedId, cfg, canEdit, canExport }: { feeds: { id: string; name: string }[]; feedId: string | null; cfg: FeedConfig | null; canEdit: boolean; canExport: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState("attributes");
  const [pre, setPre] = useState<PipelineResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!feedId);
  const [version, setVersion] = useState(0);
  const [sourceMap, setSourceMap] = useState<Record<string, string>>(cfg?.sourceMap ?? {});
  const [extra, setExtra] = useState<string[]>(cfg?.rules.map((r) => r.setAttribute) ?? []);

  useEffect(() => {
    if (!feedId) return;
    let live = true;
    setLoading(true);
    previewFeed(feedId).then((r) => {
      if (!live) return;
      if (r.ok) { setPre(r.result); setErr(null); } else { setErr(r.error); setPre(null); }
      setLoading(false);
    });
    return () => { live = false; };
  }, [feedId]);

  if (feeds.length === 0 || !feedId || !cfg) {
    return <EmptyState icon={Boxes} title="Create a feed first" description="Mapping works on a feed. Create one from your Shopify store, a feed link or a CSV file." actions={<Link href="/catalog-manager/feeds" className={buttonClass("primary")}>Go to feeds</Link>} />;
  }
  return (
    <div className="space-y-4">
      <label className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">Feed</span>
        <Select className="w-72 max-w-full" aria-label="Choose a feed" value={feedId} onChange={(e) => router.push(`/catalog-manager/mapping?feed=${e.target.value}`)}>
          {feeds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </Select>
      </label>
      <Tabs items={TABS} value={tab} onChange={setTab} label="Mapping sections" />
      {loading && <p className="text-sm text-muted" role="status">Reading your feed...</p>}
      {err && <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{err} <Link href={`/catalog-manager/feeds/${feedId}`} className="underline">Open the feed</Link></div>}
      {!loading && !err && (
        <div role="tabpanel" aria-labelledby={`tab-${tab}`} className="rounded-xl border border-border bg-card p-4 shadow-sm">
          {tab === "attributes" && <ColumnMapper key={`${feedId}-${pre?.columns.join("|")}`} feedId={feedId} columns={pre?.columns ?? []} sample={pre?.rawSample ?? []} initial={sourceMap} canEdit={canEdit} onSaved={(m) => { setSourceMap(m); setVersion((v) => v + 1); }} />}
          {tab === "rules" && <RulesEditor key={feedId} feedId={feedId} initial={cfg.rules} columns={pre?.columns ?? []} sample={pre?.rawSample ?? []} sourceMap={sourceMap} canEdit={canEdit} onSaved={(r) => { setExtra(r.map((x) => x.setAttribute)); setVersion((v) => v + 1); }} />}
          {tab === "google" && <ChannelPanel key={`g-${feedId}`} feedId={feedId} channel="GOOGLE" initial={cfg.googleMap} extraAttributes={extra} canEdit={canEdit} canExport={canExport} version={version} />}
          {tab === "meta" && <ChannelPanel key={`m-${feedId}`} feedId={feedId} channel="META" initial={cfg.metaMap} extraAttributes={extra} canEdit={canEdit} canExport={canExport} version={version} />}
        </div>
      )}
    </div>
  );
}
