"use client";
import { useEffect, useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2, Download, Mail } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { ATTRIBUTE_KEYS, CHANNEL_FIELDS, CHANNEL_LABEL, defaultChannelMap, type Channel } from "@/lib/feeds/schema";
import type { PipelineResult } from "@/lib/feeds/types";
import { emailFeedCsv, previewFeed, saveMapping } from "@/server/feeds/actions";
import { SampleTable } from "./sample-table";

/** Channel mapping (Google or Meta): attribute -> channel field, completeness checks, CSV download and email. */
export function ChannelPanel({
  feedId, channel, initial, extraAttributes, canEdit, canExport, version,
}: { feedId: string; channel: Channel; initial: Record<string, string>; extraAttributes: string[]; canEdit: boolean; canExport: boolean; version?: number }) {
  const [map, setMap] = useState<Record<string, string>>({ ...defaultChannelMap(channel), ...initial });
  const [res, setRes] = useState<PipelineResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, startSave] = useTransition();
  const [mailing, startMail] = useTransition();
  const [dirty, setDirty] = useState(false);
  const attrs = [...new Set([...ATTRIBUTE_KEYS, ...extraAttributes])];

  useEffect(() => {
    let live = true;
    setLoading(true);
    previewFeed(feedId, channel).then((r) => {
      if (!live) return;
      if (r.ok) { setRes(r.result); setErr(null); } else { setErr(r.error); setRes(null); }
      setLoading(false);
    });
    return () => { live = false; };
  }, [feedId, channel, version]);

  const save = () => startSave(async () => {
    const r = await saveMapping(feedId, channel, map);
    if (r.ok) {
      toast.success(`${channel === "GOOGLE" ? "Google" : "Meta"} mapping saved.`);
      setDirty(false);
      const p = await previewFeed(feedId, channel);
      if (p.ok) setRes(p.result);
    } else toast.error(r.error);
  });
  const mail = () => startMail(async () => {
    const r = await emailFeedCsv(feedId, channel);
    if (r.ok) toast.success(`Sent to ${r.to}.`); else toast.error(r.error);
  });

  const comp = res?.completeness;
  const byKey = new Map(comp?.fields.map((f) => [f.key, f]));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{CHANNEL_LABEL[channel]} fields</h3>
          <p className="text-sm text-muted">Pick which AdPilot attribute fills each field. Missing required fields stop products from showing in ads.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!canEdit || saving || !dirty} onClick={save}>{saving ? "Saving..." : "Save mapping"}</Button>
          <a href={`/catalog-manager/feeds/${feedId}/export?channel=${channel.toLowerCase()}`} aria-disabled={!canExport} className={buttonClass("secondary", !canExport ? "pointer-events-none opacity-50" : undefined)}><Download size={14} /> Download CSV</a>
          <Button variant="secondary" onClick={mail} disabled={!canEdit || mailing}><Mail size={14} /> {mailing ? "Sending..." : "Email me the file"}</Button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted" role="status">Checking your products...</p>
      ) : err ? (
        <div className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger" role="alert">{err}</div>
      ) : comp ? (
        <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${comp.ready ? "border-success/40 bg-success/10 text-success" : "border-warning/40 bg-warning/10 text-warning"}`} role="status">
          {comp.ready ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
          <div className="min-w-0">
            <p className="font-medium">{comp.ready ? `Ready: all ${comp.total.toLocaleString("en-IN")} products have every required field.` : `Not ready yet: ${comp.missingRequired.length} required field${comp.missingRequired.length === 1 ? " is" : "s are"} incomplete.`}</p>
            {comp.warnings.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4 text-fg">{comp.warnings.slice(0, 8).map((w) => <li key={w}>{w}</li>)}</ul>}
          </div>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[34rem] text-left text-sm">
          <caption className="sr-only">{CHANNEL_LABEL[channel]} field mapping</caption>
          <thead className="bg-surface2 text-xs text-muted">
            <tr><th scope="col" className="px-3 py-2 font-medium">Field</th><th scope="col" className="px-3 py-2 font-medium">Filled from</th><th scope="col" className="px-3 py-2 font-medium">Products with a value</th></tr>
          </thead>
          <tbody>
            {CHANNEL_FIELDS[channel].map((f) => {
              const c = byKey.get(f.key);
              const pct = c ? Math.round(c.pct * 100) : null;
              const bad = f.requirement === "required" && c && c.pct < 1;
              return (
                <tr key={f.key} className="border-t border-border">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2"><span className="font-mono text-xs">{f.label}</span>
                      <Badge tone={f.requirement === "required" ? "danger" : f.requirement === "recommended" ? "warning" : "neutral"}>{f.requirement === "required" ? "Required" : f.requirement === "recommended" ? "Recommended" : "Optional"}</Badge></div>
                    <div className="text-xs text-muted">{f.help}</div>
                  </td>
                  <td className="px-3 py-2">
                    <Select aria-label={`Attribute for ${f.label}`} value={map[f.key] ?? f.key} disabled={!canEdit} onChange={(e) => { setMap((m) => ({ ...m, [f.key]: e.target.value })); setDirty(true); }}>
                      {attrs.map((a) => <option key={a} value={a}>{a}</option>)}
                    </Select>
                  </td>
                  <td className={`px-3 py-2 ${bad ? "text-danger" : ""}`}>{pct === null ? "-" : `${pct}%`}{c && !c.mapped ? " (not mapped)" : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {res?.channelSample && res.channelColumns && (
        <div>
          <h4 className="mb-2 text-sm font-medium">What will be in the file (first {res.channelSample.length} products)</h4>
          <SampleTable columns={res.channelColumns} rows={res.channelSample} caption={`${CHANNEL_LABEL[channel]} file preview`} />
        </div>
      )}
      <p className="text-xs text-muted">Downloading only creates a file. Nothing is sent to {channel === "GOOGLE" ? "Google" : "Meta"} from here, and your Shopify products are never changed.</p>
    </div>
  );
}
