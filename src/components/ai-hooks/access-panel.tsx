"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FlaskConical, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { requestAiHooksAccess } from "@/server/ai-hooks/actions";

export type RequestStatus = "NONE" | "PENDING" | "APPROVED" | "DECLINED";

/** Shown while AI Hooks is off: what it is, a sample preview, and a way to ask for access. */
export function AccessPanel({ status, sampleHref }: { status: RequestStatus; sampleHref: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  function request() {
    setErr(null);
    start(async () => {
      const r = await requestAiHooksAccess(note);
      if (!r.ok) return setErr(r.error);
      toast.success(r.alreadyPending ? "Your request is already with the admins." : "Request sent. Your admins have been told.");
      router.refresh();
    });
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="space-y-3">
        <div className="flex items-center gap-2"><Lock size={16} className="text-accent" aria-hidden /><h2 className="font-semibold">What AI Hooks does</h2></div>
        <p className="text-sm text-muted">
          AI Hooks looks at each ad picture and its text, and labels things like the occasion, the offer, who is shown and the call to action.
          Then it shows which of those earn the best return, so you know what to make next.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Works from pictures and ad text. Video sound and motion are not read yet.</li>
          <li>Your images and ad text are sent to Anthropic once an admin turns it on.</li>
          <li>Every row shows how sure we are, based on how many ads and how much spend sit behind it.</li>
        </ul>
      </Card>
      <Card className="space-y-4">
        <div>
          <h2 className="font-semibold">Try it first</h2>
          <p className="mt-1 text-sm text-muted">See a preview with made-up ads. Nothing is sent anywhere and it does not use your data.</p>
          <Link href={sampleHref} className={`${buttonClass("secondary")} mt-3`}><FlaskConical size={16} aria-hidden /> Try it on my ads (sample)</Link>
        </div>
        <div className="border-t border-border pt-4">
          <div className="flex items-center gap-2">
            <h2 className="font-semibold">Get access</h2>
            {status === "PENDING" && <Badge tone="warning">Request pending</Badge>}
            {status === "DECLINED" && <Badge tone="danger">Request declined</Badge>}
            {status === "APPROVED" && <Badge tone="success">Approved</Badge>}
          </div>
          {status === "PENDING" ? (
            <p className="mt-1 text-sm text-muted">Your request is with your admins. We will notify you when AI Hooks is on.</p>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted">Ask your account admins to turn on AI Hooks.</p>
              <label htmlFor="req-note" className="mt-2 block text-sm font-medium">Note (optional)</label>
              <textarea id="req-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2}
                className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25"
                placeholder="Why you would like it" />
              {err && <p role="alert" className="mt-1 text-sm text-danger">{err}</p>}
              <Button type="button" className="mt-2" onClick={request} disabled={busy}>{busy ? "Sending..." : "Request access"}</Button>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
