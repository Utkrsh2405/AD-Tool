"use client";
import { useState, useTransition } from "react";
import { AlertTriangle, Check, Copy, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { SampleTable } from "@/components/catalog-manager/feeds/sample-table";
import { timeAgo } from "@/lib/format";
import type { ParseSummary } from "@/lib/feeds/types";
import { debugUrl, lookupParse } from "@/server/feeds/debugger";

export interface RecentRun { parseId: string; inputUrl: string; status: string; createdAt: string }

function reportText(s: ParseSummary): string {
  return [
    `AdPilot Catalog Debugger - Parse ID ${s.parseId}`,
    `Checked: ${s.inputUrl}${s.fetchedUrl && s.fetchedUrl !== s.inputUrl ? ` (read ${s.fetchedUrl})` : ""}`,
    `Format: ${s.format.toUpperCase()}   Products: ${s.rowCount}   Size: ${(s.bytes / 1024).toFixed(0)} KB`,
    ...(s.errors.length ? ["Problems:", ...s.errors.map((e) => `- ${e}`)] : []),
    ...(s.warnings.length ? ["Heads up:", ...s.warnings.map((e) => `- ${e}`)] : []),
    "Field coverage:",
    ...s.coverage.slice(0, 40).map((c) => `- ${c.field}: ${Math.round(c.pct * 100)}%`),
  ].join("\n");
}

export function DebuggerView({ recent, canRun }: { recent: RecentRun[]; canRun: boolean }) {
  const [url, setUrl] = useState("");
  const [pid, setPid] = useState("");
  const [res, setRes] = useState<ParseSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState<"id" | "report" | null>(null);

  const run = () => start(async () => {
    setErr(null);
    const r = await debugUrl(url);
    if (r.ok) { setRes(r.summary); if (r.summary.errors.length === 0) toast.success(`Checked. Parse ID ${r.summary.parseId}`); } else { setErr(r.error); toast.error(r.error); }
  });
  const find = (id: string) => start(async () => {
    setErr(null);
    const r = await lookupParse(id);
    if (r.ok) setRes(r.summary); else setErr(r.error);
  });
  const copy = async (what: "id" | "report") => {
    if (!res) return;
    try {
      await navigator.clipboard.writeText(what === "id" ? res.parseId : reportText(res));
      setCopied(what);
      toast.success(what === "id" ? "Parse ID copied." : "Report copied.");
      setTimeout(() => setCopied(null), 1500);
    } catch { toast.error("Could not copy. Select the text and copy it by hand."); }
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <form onSubmit={(e) => { e.preventDefault(); if (url.trim()) run(); }} className="flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="dbg-url">Store address or feed link</label>
          <Input id="dbg-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourstore.com or https://example.com/feed.csv" inputMode="url" disabled={!canRun} className="flex-1" />
          <Button type="submit" disabled={!canRun || pending || !url.trim()}><Search size={14} /> {pending ? "Checking..." : "Check feed"}</Button>
        </form>
        <p className="text-xs text-muted">Paste your store address or a feed link (CSV, TSV, XML or JSON, up to 10 MB). We read it once and keep only a 20-product sample. Private and internal addresses are blocked.{!canRun ? " You need the Marketer role to run checks." : ""}</p>
        <form onSubmit={(e) => { e.preventDefault(); if (pid.trim()) find(pid); }} className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center">
          <label className="text-sm font-medium" htmlFor="dbg-pid">Have a Parse ID?</label>
          <Input id="dbg-pid" value={pid} onChange={(e) => setPid(e.target.value)} placeholder="PRS-ABCD-2345" className="sm:w-56" />
          <Button type="submit" variant="secondary" disabled={pending || !pid.trim()}>Look up</Button>
        </form>
      </Card>

      {pending && <p className="text-sm text-muted" role="status">Working on it...</p>}
      {err && <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{err}</div>}

      {res && (
        <Card className="space-y-4" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-muted">Parse ID</p>
              <p className="font-mono text-lg font-semibold tracking-wide">{res.parseId}</p>
              <p className="text-xs text-muted" suppressHydrationWarning>{timeAgo(res.createdAt)}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => copy("id")} aria-label="Copy Parse ID">{copied === "id" ? <Check size={14} /> : <Copy size={14} />} Copy ID</Button>
              <Button variant="secondary" onClick={() => copy("report")} aria-label="Copy full report">{copied === "report" ? <Check size={14} /> : <Copy size={14} />} Copy report</Button>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-muted">Format</dt><dd className="font-medium">{res.format === "unknown" ? "Not recognised" : res.format.toUpperCase()}</dd></div>
            <div><dt className="text-muted">Products found</dt><dd className="font-medium">{res.rowCount.toLocaleString("en-IN")}{res.truncated ? "+" : ""}</dd></div>
            <div><dt className="text-muted">Fields</dt><dd className="font-medium">{res.columns.length}</dd></div>
            <div><dt className="text-muted">Size</dt><dd className="font-medium">{res.bytes ? `${(res.bytes / 1024).toFixed(0)} KB` : "-"}</dd></div>
          </dl>
          {res.errors.length > 0 && (
            <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm"><p className="mb-1 flex items-center gap-1.5 font-medium text-danger"><AlertTriangle size={14} /> Problems</p><ul className="list-disc pl-5">{res.errors.map((e) => <li key={e}>{e}</li>)}</ul></div>
          )}
          {res.warnings.length > 0 && (
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm"><p className="mb-1 font-medium text-warning">Heads up</p><ul className="list-disc pl-5">{res.warnings.slice(0, 10).map((e) => <li key={e}>{e}</li>)}</ul></div>
          )}
          {res.coverage.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold">Field coverage</h3>
              <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {res.coverage.slice(0, 40).map((c) => (
                  <li key={c.field} className="text-sm">
                    <div className="flex justify-between gap-2"><span className="truncate" title={c.field}>{c.field}</span><span className={c.pct < 0.5 ? "text-warning" : "text-muted"}>{Math.round(c.pct * 100)}%</span></div>
                    <div className="h-1.5 overflow-hidden rounded bg-surface2" role="img" aria-label={`${c.field} filled on ${Math.round(c.pct * 100)} percent of products`}><div className={`h-full ${c.pct < 0.5 ? "bg-warning" : "bg-success"}`} style={{ width: `${Math.round(c.pct * 100)}%` }} /></div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {res.sample.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold">First {Math.min(res.sample.length, 5)} products</h3>
              <SampleTable columns={res.columns.slice(0, 12)} rows={res.sample.slice(0, 5)} caption="First products found" />
            </div>
          )}
        </Card>
      )}

      {recent.length > 0 && (
        <Card>
          <h2 className="mb-2 text-sm font-semibold">Recent checks</h2>
          <ul className="divide-y divide-border text-sm">
            {recent.map((r) => (
              <li key={r.parseId} className="flex flex-wrap items-center gap-2 py-2">
                <button className="font-mono text-accent underline-offset-2 hover:underline" onClick={() => { setPid(r.parseId); find(r.parseId); }}>{r.parseId}</button>
                <Badge tone={r.status === "OK" ? "success" : r.status === "WARN" ? "warning" : "danger"}>{r.status === "OK" ? "Looks good" : r.status === "WARN" ? "Warnings" : r.status === "BLOCKED" ? "Blocked" : "Failed"}</Badge>
                <span className="min-w-0 flex-1 truncate text-muted" title={r.inputUrl}>{r.inputUrl}</span>
                <span className="text-xs text-muted" suppressHydrationWarning>{timeAgo(r.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
