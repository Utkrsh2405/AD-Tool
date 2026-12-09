"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, Trash2, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { SampleBadge } from "@/components/demo/demo-badge";
import { useDateRange } from "@/components/shell/use-date-range";
import { formatInr, formatNumberIndian } from "@/lib/format";
import { CONFIDENCE_EXPLAINER } from "@/lib/ai-hooks/confidence";
import { NEEDS_VIDEO_LABEL, type DimensionSource } from "@/lib/ai-hooks/dimensions";
import type { DimensionTable } from "@/lib/ai-hooks/aggregate";
import { toast } from "@/components/ui/toast";
import { removeCustomDimension } from "@/server/ai-hooks/actions";
import { ConfidenceDots } from "./confidence-dots";
import { CustomDimensionDialog } from "./custom-dimension-dialog";

export interface PickerDim { key: string; label: string; source: DimensionSource; isCustom: boolean }

export interface AiHooksViewProps {
  isSample: boolean;
  dims: PickerDim[];
  tables: DimensionTable[];
  platform: "ALL" | "META" | "GOOGLE";
  canAddDimension: boolean;
  /** Real mode: how much of the spend-bearing ads have tags. */
  coverage?: { adsWithSpend: number; adsTagged: number };
}

export function AiHooksView({ isSample, dims, tables, platform, canAddDimension, coverage }: AiHooksViewProps) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const range = useDateRange();
  const [active, setActive] = useState(dims.find((d) => d.source === "IMAGE_COPY")?.key ?? dims[0]?.key);
  const [dlg, setDlg] = useState(false);
  const [removing, startRemove] = useTransition();
  const byKey = useMemo(() => new Map(tables.map((t) => [t.key, t])), [tables]);
  const dim = dims.find((d) => d.key === active) ?? dims[0];
  const table = dim ? byKey.get(dim.key) : undefined;
  const needsVideo = !isSample && dim?.source === "VIDEO_AUDIO";

  function removeDim(key: string, label: string) {
    if (!window.confirm(`Remove "${label}"? Its tags stay saved, but it will no longer show here.`)) return;
    startRemove(async () => {
      const r = await removeCustomDimension(key);
      if (!r.ok) return void toast.error(r.error);
      toast.success("Dimension removed.");
      setActive(dims.find((d) => d.source === "IMAGE_COPY")?.key ?? "");
      router.refresh();
    });
  }

  function setPlatform(v: string) {
    const p = new URLSearchParams(sp.toString());
    if (v === "ALL") p.delete("platform");
    else p.set("platform", v);
    router.replace(`${path}?${p.toString()}`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="hooks-platform" className="mb-1 block text-xs font-medium text-muted">Platform</label>
            <Select id="hooks-platform" value={platform} onChange={(e) => setPlatform(e.target.value)} className="w-40">
              <option value="ALL">All platforms</option>
              <option value="META">Meta</option>
              <option value="GOOGLE">Google</option>
            </Select>
          </div>
          <p className="text-sm text-muted">Dates: {range.from} to {range.to} (change them at the top of the page)</p>
        </div>
        {canAddDimension && (
          <Button type="button" variant="secondary" onClick={() => setDlg(true)}>
            <Plus size={16} aria-hidden /> Describe your own dimension
          </Button>
        )}
      </div>

      <nav aria-label="Dimensions" className="flex flex-wrap gap-2">
        {dims.map((d) => {
          const on = d.key === dim?.key;
          const locked = !isSample && d.source === "VIDEO_AUDIO";
          return (
            <button
              key={d.key} type="button" aria-pressed={on} onClick={() => setActive(d.key)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${on ? "border-accent bg-accent/10 font-medium text-accent" : "border-border bg-card text-fg hover:bg-surface2"}`}
            >
              {locked && <Video size={13} aria-hidden className="text-muted" />}
              {d.label}
              {isSample && d.source === "VIDEO_AUDIO" && <span className="text-xs text-muted">(needs video)</span>}
            </button>
          );
        })}
      </nav>

      {dim && (
        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="text-base font-semibold">{dim.label}</h2>
            <div className="flex items-center gap-2">
              {isSample && <SampleBadge />}
              {dim.isCustom && canAddDimension && (
                <Button type="button" variant="secondary" disabled={removing} onClick={() => removeDim(dim.key, dim.label)}>
                  <Trash2 size={14} aria-hidden /> Remove dimension
                </Button>
              )}
              {dim.source === "VIDEO_AUDIO" && isSample && <span className="text-xs text-muted">Needs video analysis for real data (coming soon)</span>}
            </div>
          </div>

          {needsVideo ? (
            <EmptyState icon={Video} title={NEEDS_VIDEO_LABEL} description="This one needs the actual video or sound, which our AI cannot read yet. Preview it with the sample data to see how it will look." actions={<Link href="?mode=sample" className="text-sm font-medium text-accent underline">Show sample data</Link>} />
          ) : !table || table.rows.length === 0 ? (
            <EmptyState
              title={dim.isCustom ? "No tags for this dimension yet" : "Nothing to rank yet"}
              description={isSample ? "No sample ads match this filter." : "Run tagging so the AI can label your creatives, then ads with spend in these dates will show up here."}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only">{dim.label} ranked by return on ad spend</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted">
                    <th scope="col" className="px-4 py-2 font-medium">#</th>
                    <th scope="col" className="px-2 py-2 font-medium">Value</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">ROAS</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Ads</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Spend</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Share of spend</th>
                    <th scope="col" className="px-4 py-2 font-medium">How sure are we?</th>
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((r, i) => (
                    <tr key={r.value} className="border-b border-border last:border-0">
                      <td className="px-4 py-2.5 text-muted">{i + 1}</td>
                      <th scope="row" className="px-2 py-2.5 text-left font-medium">{r.value}</th>
                      <td className="px-2 py-2.5 text-right tabular-nums">{r.roas === null ? "-" : `${r.roas.toFixed(2)}x`}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatNumberIndian(r.adsCount)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{formatInr(r.spend, { compact: true })}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums">{(r.spendShare * 100).toFixed(0)}%</td>
                      <td className="px-4 py-2.5"><ConfidenceDots c={r.confidence} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="border-t border-border px-4 py-2.5 text-xs text-muted">
            {CONFIDENCE_EXPLAINER}
            {isSample ? " These are made-up ads for a preview, not your data." : coverage ? ` ${formatNumberIndian(coverage.adsTagged)} of ${formatNumberIndian(coverage.adsWithSpend)} ads with spend are tagged.` : ""}
            {dim.isCustom && " Your own dimension is judged from the picture and ad text only."}
          </p>
        </Card>
      )}
      <CustomDimensionDialog open={dlg} onClose={() => setDlg(false)} isSample={isSample} />
    </div>
  );
}
