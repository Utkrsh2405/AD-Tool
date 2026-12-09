"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestPasswordReset, completePasswordReset } from "@/server/auth-flows/reset";
import { OtpInput } from "./otp-input";
import { PasswordField, StrengthMeter } from "./password-field";
import { useCountdown } from "./use-countdown";

export function ForgotForm() {
  const [step, setStep] = useState<"email" | "reset">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [devCode, setDevCode] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const { left, start } = useCountdown();

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (busy || (step === "reset" && left > 0)) return;
    setBusy(true); setError(null);
    try {
      const r = await requestPasswordReset(email);
      if (!r.ok) return setError(r.error);
      start(r.data.cooldownSec); setDevCode(r.data.devCode); setStep("reset");
    } catch { setError("Something went wrong. Please try again."); } finally { setBusy(false); }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null); setFe({});
    try {
      const r = await completePasswordReset({ email, code, newPassword: pw });
      if (!r.ok) { setFe(r.fieldErrors ?? {}); if (r.fieldErrors?.code) setCode(""); return setError(r.error); }
      window.location.assign("/login?reset=1");
    } catch { setError("Something went wrong. Please try again."); } finally { setBusy(false); }
  }

  if (step === "email") {
    return (
      <form onSubmit={send} className="space-y-3" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="fp-email" className="text-sm font-medium">Email</label>
          <Input id="fp-email" type="email" inputMode="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@yourbrand.com" />
        </div>
        <div aria-live="polite" className="text-sm">{error && <p className="text-danger">{error}</p>}</div>
        <Button type="submit" className="w-full" disabled={busy || !email}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden />} Email me a code</Button>
        <p className="text-center text-xs"><Link href="/login" className="text-muted hover:text-fg hover:underline">Back to sign in</Link></p>
      </form>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <p className="text-sm text-muted">If <strong className="break-all text-fg">{email}</strong> has an account, a code is on its way. It works for 10 minutes.</p>
      {devCode && <p role="status" className="rounded-lg bg-warning/15 px-3 py-2 text-xs text-warning">Local development only: your code is <strong className="font-mono text-sm tracking-widest">{devCode}</strong>.</p>}
      <OtpInput value={code} onChange={setCode} disabled={busy} invalid={!!fe.code} />
      <div>
        <PasswordField label="New password" value={pw} onChange={setPw} autoComplete="new-password" error={fe.newPassword} hint="At least 10 characters. Avoid common passwords." />
        <StrengthMeter password={pw} />
      </div>
      <div aria-live="polite" className="text-sm">{error && <p className="text-danger">{error}</p>}</div>
      <Button type="submit" className="w-full" disabled={busy || code.length !== 6 || pw.length < 10}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden />} Set new password</Button>
      <p className="text-center text-xs text-muted">
        <button type="button" onClick={() => send()} disabled={left > 0 || busy} className="font-medium text-accent hover:underline disabled:text-muted disabled:no-underline">{left > 0 ? `Send again in ${left}s` : "Send a new code"}</button>
        {" · "}<Link href="/login" className="hover:text-fg hover:underline">Back to sign in</Link>
      </p>
    </form>
  );
}
