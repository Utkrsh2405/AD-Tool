"use client";
import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { PasswordField, StrengthMeter } from "@/components/auth/password-field";
import { changePassword } from "@/server/auth-flows/change-password";

export function ChangePasswordCard({ email, hasPassword }: { email: string; hasPassword: boolean }) {
  const [cur, setCur] = useState("");
  const [nw, setNw] = useState("");
  const [busy, setBusy] = useState(false);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setFe({}); setError(null);
    try {
      const r = await changePassword({ currentPassword: cur, newPassword: nw });
      if (!r.ok) { setFe(r.fieldErrors ?? {}); setError(r.error); return; }
      toast.success("Password changed. You will be signed out everywhere, so please sign in again.", { duration: 6000 });
      setTimeout(() => window.location.assign("/login?reset=1"), 1500);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">Your password</h2>
        <p className="text-sm text-muted">Signed in as {email}. Changing it signs you out on all devices.</p>
      </div>
      {!hasPassword ? (
        <p className="rounded-lg bg-surface2 px-3 py-2 text-sm text-muted">You sign in without a password right now. To add one, sign out and use <strong>Forgot password?</strong> on the sign-in page.</p>
      ) : (
        <form onSubmit={submit} className="max-w-sm space-y-3" noValidate>
          <PasswordField label="Current password" value={cur} onChange={setCur} error={fe.currentPassword} />
          <div>
            <PasswordField label="New password" value={nw} onChange={setNw} autoComplete="new-password" error={fe.newPassword} hint="At least 10 characters. Avoid common passwords." />
            <StrengthMeter password={nw} />
          </div>
          <div aria-live="polite" className="text-sm">{error && !fe.currentPassword && !fe.newPassword && <p className="text-danger">{error}</p>}</div>
          <Button type="submit" disabled={busy || !cur || nw.length < 10}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden />} Change password</Button>
        </form>
      )}
    </Card>
  );
}
