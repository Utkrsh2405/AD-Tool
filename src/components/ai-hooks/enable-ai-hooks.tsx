"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { setAiHooksEnabledAction } from "@/server/ai-hooks/actions";

/** Admin switch for AI Hooks. Turning it on needs a tick confirming images and ad text go to Anthropic. */
export function EnableAiHooks({ enabled, isAdmin }: { enabled: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function apply(next: boolean) {
    setErr(null);
    start(async () => {
      const r = await setAiHooksEnabledAction(next, ack);
      if (!r.ok) return setErr(r.error);
      toast.success(next ? "AI Hooks is on." : "AI Hooks is off. Your saved tags are kept.");
      setOpen(false); setAck(false);
      router.refresh();
    });
  }

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-start gap-3">
        <ShieldCheck size={18} className="mt-0.5 text-accent" aria-hidden />
        <div className="text-sm">
          <p className="font-medium">AI Hooks is {enabled ? "on" : "off"} for your account</p>
          <p className="text-muted">{isAdmin ? "Only an Admin can change this." : "Ask an Admin to change this."}</p>
        </div>
      </div>
      <Switch label="AI Hooks" checked={enabled} disabled={!isAdmin || busy} onChange={(v) => (v ? setOpen(true) : apply(false))} />
      <Dialog open={open} onClose={() => setOpen(false)} title="Turn on AI Hooks?" description="To label your creatives, we send them to Anthropic (the company behind Claude).">
        <div className="space-y-3 text-sm">
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>What is sent: your ad pictures (or video thumbnails) and ad text, one creative at a time.</li>
            <li>Not sent: customer details, order data or your ad account logins.</li>
            <li>Each creative is labelled once and the result is saved. It costs a small amount from your monthly AI budget, and you see an estimate before every run.</li>
            <li>Video sound and motion are not read yet.</li>
          </ul>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" />
            <span>I understand my ad images and ad text will be sent to Anthropic.</span>
          </label>
          {err && <p role="alert" className="text-danger">{err}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" disabled={!ack || busy} onClick={() => apply(true)}>{busy ? "Turning on..." : "Turn on AI Hooks"}</Button>
          </div>
        </div>
      </Dialog>
    </Card>
  );
}
