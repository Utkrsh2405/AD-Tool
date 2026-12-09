"use client";
import { useState } from "react";
import { KeyRound, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { normalizeOrigin, redirectUrisFor } from "@/lib/app-url";
import type { OtpMode, SetupStatus } from "@/lib/auth-setup/contract";
import { CheckButton, CopyField, DeepLink, ResultBanner, SecretField, StuckHelp } from "@/components/connect/kit";
import { saveAuthMethods } from "@/server/setup/methods";
import { saveGoogleCredentials, testGoogleCredentials } from "@/server/setup/google";
import { saveEmailProvider, sendTestEmail } from "@/server/setup/email";
import { Field, Panel } from "./ui";

function Card({ icon, title, desc, right, children }: { icon: React.ReactNode; title: string; desc: string; right: React.ReactNode; children?: React.ReactNode }) {
  return (
    <Panel>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface2 text-muted">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-0.5 text-sm text-muted">{desc}</p>
        </div>
        {right}
      </div>
      {children && <div className="mt-4 space-y-3 border-t border-border pt-4">{children}</div>}
    </Panel>
  );
}

export function SignInStep({ status, refresh, onDone, onBack }: { status: SetupStatus; refresh: () => Promise<void>; onDone: () => void; onBack: () => void }) {
  const m = status.settings.methods;
  const [otpAs, setOtpAs] = useState<OtpMode>(m.emailOtp ? m.otpAs : "OFF");
  const [google, setGoogle] = useState(m.google);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const emailReady = status.settings.email.provider === "RESEND" && !!status.settings.email.keyHint;
  const googleReady = !!status.settings.google.clientId && !!status.settings.google.secretHint;

  async function next() {
    setErr("");
    setBusy(true);
    const r = await saveAuthMethods({ password: true, emailOtp: otpAs !== "OFF", otpAs, google });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    await refresh();
    toast.success("Sign-in options saved");
    onDone();
  }

  return (
    <div className="space-y-4">
      <Card icon={<KeyRound size={16} />} title="Email + password" desc="Always on for you, the owner, so you can never be locked out." right={<Switch checked disabled onChange={() => {}} label="Email and password sign-in (always on)" />} />

      <Card
        icon={<Mail size={16} />}
        title="Email code (OTP)"
        desc="A 6-digit code sent to your inbox. An OTP is a one-time password that works once and expires in 10 minutes."
        right={<Switch checked={otpAs !== "OFF"} onChange={(v) => setOtpAs(v ? "SECOND_FACTOR" : "OFF")} label="Email code sign-in" />}
      >
        {otpAs !== "OFF" && (
          <>
            <div role="radiogroup" aria-label="How email codes are used" className="grid gap-2 sm:grid-cols-2">
              {([["LOGIN", "Use a code instead of a password", "Fewer things to remember."], ["SECOND_FACTOR", "Ask for a code after the password", "Extra safe. Recommended."]] as const).map(([v, t, d]) => (
                <button key={v} type="button" role="radio" aria-checked={otpAs === v} onClick={() => setOtpAs(v)}
                  className={cn("rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", otpAs === v ? "border-accent bg-accent/5" : "border-border hover:bg-surface2")}>
                  <span className="block font-medium">{t}</span>
                  <span className="block text-xs text-muted">{d}</span>
                </button>
              ))}
            </div>
            <EmailSetup status={status} refresh={refresh} ready={emailReady} />
          </>
        )}
      </Card>

      <Card
        icon={<span className="text-sm font-bold">G</span>}
        title="Sign in with Google"
        desc="One click for your team, no new password. Needs a free Google OAuth client (about 3 minutes)."
        right={<Switch checked={google} onChange={setGoogle} label="Google sign-in" />}
      >
        {google && <GoogleSetup status={status} refresh={refresh} ready={googleReady} />}
      </Card>

      {err && <ResultBanner kind="error">{err}</ResultBanner>}
      <div className="flex items-center justify-between pt-1">
        <Button variant="ghost" onClick={onBack}>Back</Button>
        <Button onClick={next} disabled={busy} aria-busy={busy}>{busy ? "Saving…" : "Continue"}</Button>
      </div>
    </div>
  );
}

function EmailSetup({ status, refresh, ready }: { status: SetupStatus; refresh: () => Promise<void>; ready: boolean }) {
  const e = status.settings.email;
  const [apiKey, setApiKey] = useState("");
  const [from, setFrom] = useState(e.from ?? "");
  const [busy, setBusy] = useState<"" | "save" | "test">("");
  const [res, setRes] = useState<{ ok: boolean; msg: string } | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});

  async function save(): Promise<boolean> {
    setBusy("save");
    const r = await saveEmailProvider({ provider: "RESEND", apiKey, from });
    setBusy("");
    if (!r.ok) { setFe(r.fieldErrors ?? {}); setRes({ ok: false, msg: r.error }); return false; }
    setFe({}); setApiKey(""); await refresh();
    return true;
  }
  async function test() {
    if ((apiKey || !ready) && !(await save())) return;
    setBusy("test");
    const r = await sendTestEmail();
    setBusy("");
    setRes(r.ok ? { ok: r.data.ok, msg: r.data.message } : { ok: false, msg: r.error });
  }

  return (
    <div className="space-y-3 rounded-lg bg-surface2 p-3">
      <p className="text-sm font-medium">Email service (Resend)</p>
      <p className="text-xs text-muted">
        Resend is a free service that sends emails for you.
        {!status.requiresSetupKey && " On your own computer, codes also appear on screen if email is not set up."}
      </p>
      <div className="flex flex-wrap gap-2"><DeepLink href="https://resend.com/api-keys">Get a Resend API key</DeepLink></div>
      {ready && <p className="text-xs text-success">Saved key {e.keyHint}. Leave the box empty to keep it.</p>}
      <SecretField label="Resend API key" value={apiKey} onChange={setApiKey} placeholder={ready ? "Keep saved key" : "re_..."} hint={fe.apiKey ? <span className="text-danger">{fe.apiKey}</span> : undefined} />
      <Field label="Send from" error={fe.from} hint="Leave blank to use the Resend test sender. It only delivers to the email you signed up to Resend with.">
        <Input value={from} onChange={(ev) => setFrom(ev.target.value)} placeholder="AdPilot <hello@yourbrand.com>" aria-label="Send from address" />
      </Field>
      <div className="flex flex-wrap gap-2">
        <CheckButton onClick={test} loading={busy === "test"} disabled={busy !== "" || (!ready && !apiKey)}>Send me a test email</CheckButton>
        <Button variant="secondary" onClick={async () => { if (await save()) toast.success("Email details saved"); }} disabled={busy !== "" || (!apiKey && !from)}>Save only</Button>
      </div>
      {res && <ResultBanner kind={res.ok ? "success" : "error"}>{res.msg}</ResultBanner>}
    </div>
  );
}

function GoogleSetup({ status, refresh, ready }: { status: SetupStatus; refresh: () => Promise<void>; ready: boolean }) {
  const [clientId, setClientId] = useState(status.settings.google.clientId ?? "");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; msg: string } | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [live, setLive] = useState(status.isLocalOrigin ? "" : status.origin);
  const current = typeof window !== "undefined" ? window.location.origin : status.origin;
  const liveOrigin = normalizeOrigin(live);
  const cur = redirectUrisFor(current);
  const local = redirectUrisFor("http://localhost:3000");
  const liveUris = liveOrigin && liveOrigin !== cur.origin ? redirectUrisFor(liveOrigin) : null;

  async function check() {
    setBusy(true); setRes(null);
    const s = await saveGoogleCredentials({ clientId, clientSecret: secret });
    if (!s.ok) { setBusy(false); setFe(s.fieldErrors ?? {}); return setRes({ ok: false, msg: s.error }); }
    setFe({}); setSecret("");
    const t = await testGoogleCredentials();
    setBusy(false);
    await refresh();
    setRes(t.ok ? { ok: t.data.ok, msg: t.data.message } : { ok: false, msg: t.error });
    try { sessionStorage.setItem("adpilot_google_check", t.ok && t.data.ok ? "ok" : "failed"); } catch { /* private mode */ }
  }

  if (status.settings.google.fromEnv) return <ResultBanner kind="success">Google sign-in is already set by your hosting settings. Nothing to do here.</ResultBanner>;
  return (
    <div className="space-y-3 rounded-lg bg-surface2 p-3 text-sm">
      <ol className="list-decimal space-y-1 pl-5 text-xs text-muted">
        <li>Open Google Cloud and create an <b>OAuth client ID</b> of type <b>Web application</b>.</li>
        <li>Paste the addresses below into <b>Authorised JavaScript origins</b> and <b>Authorised redirect URIs</b>.</li>
        <li>Copy the Client ID and Client secret back here.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <DeepLink href="https://console.cloud.google.com/apis/credentials/oauthclient">Open Google credentials</DeepLink>
      </div>
      <Field label="Your live domain (optional, to get its addresses too)" hint="Example: https://app.yourbrand.com. You can add it later.">
        <Input value={live} onChange={(e) => setLive(e.target.value)} placeholder="https://app.yourbrand.com" aria-label="Your live domain" />
      </Field>
      <CopyField label="Authorised origin (this address)" value={cur.origin} />
      <CopyField label="Redirect URI (this address)" value={cur.googleSignIn} />
      {cur.origin !== local.origin && <CopyField label="Redirect URI (local testing)" value={local.googleSignIn} />}
      {liveUris && (<><CopyField label="Authorised origin (live domain)" value={liveUris.origin} /><CopyField label="Redirect URI (live domain)" value={liveUris.googleSignIn} /></>)}
      {ready && <p className="text-xs text-success">Saved Client ID. Secret {status.settings.google.secretHint}. Leave the secret empty to keep it.</p>}
      <Field label="Client ID" error={fe.clientId}><Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="123456789-abc.apps.googleusercontent.com" aria-label="Google Client ID" autoComplete="off" spellCheck={false} /></Field>
      <SecretField label="Client secret" value={secret} onChange={setSecret} placeholder={ready ? "Keep saved secret" : "GOCSPX-..."} hint={fe.clientSecret ? <span className="text-danger">{fe.clientSecret}</span> : undefined} />
      <CheckButton onClick={check} loading={busy} disabled={!clientId}>Save and check</CheckButton>
      {res && <ResultBanner kind={res.ok ? "success" : "error"}>{res.msg}</ResultBanner>}
      <StuckHelp items={[
        { q: "Google says redirect_uri_mismatch", a: "The address in the browser must match one you pasted, letter for letter, with no trailing slash." },
        { q: "I want to do this later", a: "Switch Google sign-in off above and continue. You can add it any time in Settings, Sign-in." },
      ]} />
    </div>
  );
}
