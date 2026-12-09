"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatInr } from "@/lib/format";
import { SimulatedBadge } from "./simulated-badge";

export interface PreviewConfirmProps {
  open: boolean;
  onClose: () => void;
  /** Called with go-live choice. Default and safest is live=false (create paused / nothing spends). */
  onConfirm: (opts: { live: boolean; typed?: string }) => void | Promise<void>;
  title: string;
  /** Plain-English bullets of exactly what will be created or sent. */
  summary: string[];
  /** Optional extra block (counts table, warnings). */
  children?: ReactNode;
  /** Worst-case spend in rupees. Omit for actions that cannot spend money (audiences, uploads). */
  worstCaseInr?: number | null;
  worstCaseNote?: string;
  /** Show the go-live option (needs typing LAUNCH). Only for things that can spend. */
  allowLive?: boolean;
  simulated?: boolean;
  busy?: boolean;
  /** Label for the safe action. Default "Create paused". */
  safeLabel?: string;
  warnings?: string[];
}

/** Shared "check this before it happens" dialog. Going live requires typing LAUNCH exactly. */
export function PreviewConfirm({ open, onClose, onConfirm, title, summary, children, worstCaseInr, worstCaseNote, allowLive, simulated, busy, safeLabel = "Create paused", warnings }: PreviewConfirmProps) {
  const [live, setLive] = useState(false);
  const [typed, setTyped] = useState("");
  useEffect(() => { if (!open) { setLive(false); setTyped(""); } }, [open]);
  const canGoLive = !live || typed === "LAUNCH";
  return (
    <Dialog open={open} onClose={onClose} title={title} description="Check the details. Nothing happens until you confirm." className="max-w-lg">
      <div className="space-y-4">
        {simulated && <div className="flex items-center gap-2 text-sm text-muted"><SimulatedBadge /> Demo account: this stays inside AdPilot.</div>}
        <ul className="list-disc space-y-1 pl-5 text-sm">{summary.map((s) => <li key={s}>{s}</li>)}</ul>
        {children}
        {warnings && warnings.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        )}
        {worstCaseInr !== undefined && (
          <div className="rounded-lg border border-border bg-surface2 p-3 text-sm">
            <p className="font-medium">Most this could spend: {worstCaseInr === null ? "no limit set" : formatInr(worstCaseInr)}</p>
            {worstCaseNote && <p className="mt-0.5 text-xs text-muted">{worstCaseNote}</p>}
          </div>
        )}
        {allowLive && (
          <div className="space-y-2">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--accent))]" />
              <span>Start spending right away <span className="text-muted">(otherwise it is created paused and you switch it on later)</span></span>
            </label>
            {live && (
              <div>
                <label htmlFor="launch-confirm" className="block text-xs text-muted">{simulated ? "Type LAUNCH to confirm. No real money in demo — this is a simulation." : "Type LAUNCH to confirm you want this to start spending real money"}</label>
                <Input id="launch-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" placeholder="LAUNCH" className="mt-1" />
              </div>
            )}
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button disabled={busy || !canGoLive} onClick={() => onConfirm({ live, typed: live ? typed : undefined })}>
            {busy ? "Working..." : live ? "Launch now" : safeLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
