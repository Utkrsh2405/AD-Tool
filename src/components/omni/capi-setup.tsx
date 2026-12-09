"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { saveCapiConfig, sendTestEvent } from "@/server/omni/actions";

export function CapiSetup({ pixelId, testEventCode, hasToken, canEdit, canSend, sendDisabledReason }: { pixelId: string; testEventCode: string; hasToken: boolean; canEdit: boolean; canSend: boolean; sendDisabledReason: string | null }) {
  const [px, setPx] = useState(pixelId);
  const [tok, setTok] = useState("");
  const [code, setCode] = useState(testEventCode);
  const [pending, start] = useTransition();
  const [sending, startSend] = useTransition();
  const sendOff = !canSend || !!sendDisabledReason;
  return (
    <div className="space-y-4">
      <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveCapiConfig({ pixelId: px, accessToken: tok, testEventCode: code }); (r.ok ? toast.success : toast.error)(r.message); if (r.ok) setTok(""); }); }}>
        <label className="text-sm">Pixel ID<Input value={px} onChange={(e) => setPx(e.target.value)} inputMode="numeric" disabled={!canEdit} placeholder="123456789012345" className="mt-1" /></label>
        <label className="text-sm">Access token<Input type="password" autoComplete="off" value={tok} onChange={(e) => setTok(e.target.value)} disabled={!canEdit} placeholder={hasToken ? "Saved (hidden). Paste to replace" : "Paste from Events Manager"} className="mt-1" /></label>
        <label className="text-sm">Test event code<Input value={code} onChange={(e) => setCode(e.target.value)} disabled={!canEdit} placeholder="TEST12345" className="mt-1" /></label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
          <Button type="submit" disabled={!canEdit || pending}>{pending ? "Saving..." : "Save settings"}</Button>
          {!canEdit && <span className="text-xs text-muted">Only admins can change these.</span>}
        </div>
      </form>
      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
        <Button variant="secondary" disabled={sendOff || sending} aria-describedby="send-reason"
          onClick={() => startSend(async () => { const r = await sendTestEvent(); (r.ok ? toast.success : toast.error)(r.message); })}>
          {sending ? "Recording..." : "Send test event (simulated)"}
        </Button>
        <p id="send-reason" className="text-xs text-muted">{sendDisabledReason ?? (canSend ? "Simulated: records a sample event here. Nothing is sent to Meta." : "You need marketer access.")}</p>
      </div>
    </div>
  );
}
