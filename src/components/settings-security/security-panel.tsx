"use client";
import { useState, useTransition, type ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/toast";
import { CopyChip } from "@/components/setup/copy-button";
import type { PublicSettings, RedirectUris, ActionResult, OtpMode, SignupMode } from "@/lib/auth-setup/contract";
import { saveAuthMethods } from "@/server/setup/methods";
import { saveGoogleCredentials, testGoogleCredentials } from "@/server/setup/google";
import { saveEmailProvider, sendTestEmail } from "@/server/setup/email";
import { saveSignupPolicy } from "@/server/setup/signup";

function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </Card>
  );
}
function Row({ title, hint, control }: { title: string; hint?: ReactNode; control: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 text-sm"><div className="font-medium">{title}</div>{hint && <div className="text-muted">{hint}</div>}</div>
      <div className="shrink-0 pt-0.5">{control}</div>
    </div>
  );
}
function Field({ label, id, error, children }: { label: string; id: string; error?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export function SecurityPanel({ settings, uris, changed, isLocal }: {
  settings: PublicSettings;
  uris: RedirectUris;
  changed: { changed: boolean; previous: string | null; current: string };
  isLocal: boolean;
}) {
  const [pending, start] = useTransition();
  const [m, setM] = useState(settings.methods);
  const [clientId, setClientId] = useState(settings.google.clientId ?? "");
  const [secret, setSecret] = useState("");
  const [replaceSecret, setReplaceSecret] = useState(!settings.google.secretHint);
  const [provider, setProvider] = useState(settings.email.provider);
  const [apiKey, setApiKey] = useState("");
  const [replaceKey, setReplaceKey] = useState(!settings.email.keyHint);
  const [from, setFrom] = useState(settings.email.from ?? "");
  const [mode, setMode] = useState<SignupMode>(settings.signup.mode);
  const [emails, setEmails] = useState(settings.signup.emails.join("\n"));
  const [domains, setDomains] = useState(settings.signup.domains.join("\n"));
  const [fe, setFe] = useState<Record<string, string>>({});
  const [which, setWhich] = useState<string | null>(null);

  function run<T>(name: string, fn: () => Promise<ActionResult<T>>, ok: string, after?: (d: T) => void) {
    setFe({}); setWhich(name);
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) { setFe(r.fieldErrors ?? {}); toast.error(r.error); return; }
        // Test actions return ok:true with data {ok,message}; a failed test must not look like success.
        const t = r.data as { ok?: unknown; message?: unknown } | undefined;
        if (t && typeof t === "object" && t.ok === false) { toast.error(typeof t.message === "string" ? t.message : "The check did not pass."); return; }
        if (t && typeof t === "object" && t.ok === true && typeof t.message === "string") toast.success(t.message); else toast.success(ok);
        after?.(r.data);
      } catch {
        toast.error("Something went wrong. Please try again.");
      }
    });
  }
  const busy = (n: string) => pending && which === n;
  const split = (s: string) => s.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

  return (
    <div className="space-y-6">
      {settings.appUrlEnv && (
        <div role="alert" className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <div className="min-w-0">
            <div className="font-medium">APP_URL is set to <code className="break-all font-mono text-xs">{settings.appUrlEnv}</code></div>
            <p className="text-muted">This is set in your environment and wins over everything — remove it on Vercel so your domain is detected automatically.</p>
          </div>
        </div>
      )}
      {changed.changed && (
        <div role="alert" className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <div>
            <div className="font-medium">Your address changed. Add the new links in Google Cloud.</div>
            <p className="text-muted">AdPilot moved from <code className="font-mono text-xs">{changed.previous}</code> to <code className="font-mono text-xs">{changed.current}</code>. Google only lets people sign in from addresses you have listed, so paste the links below into your Google OAuth settings.</p>
          </div>
        </div>
      )}

      <Section title="How people sign in" hint="Keep at least one method on, or nobody can get in.">
        <Row title="Email and password" hint="People type a password you can reset by email." control={<Switch label="Email and password" checked={m.password} onChange={(v) => setM({ ...m, password: v })} />} />
        <Row title="Email code" hint="We email a 6-digit code. Needs the email service below." control={<Switch label="Email code" checked={m.emailOtp} onChange={(v) => setM({ ...m, emailOtp: v, otpAs: v && m.otpAs === "OFF" ? "LOGIN" : m.otpAs })} />} />
        {m.emailOtp && (
          <div className="ml-0 space-y-1.5 rounded-lg bg-surface2 p-3">
            <label htmlFor="otp-as" className="text-sm font-medium">How the code is used</label>
            <Select id="otp-as" value={m.otpAs === "OFF" ? "LOGIN" : m.otpAs} onChange={(e) => setM({ ...m, otpAs: e.target.value as OtpMode })}>
              <option value="LOGIN">Instead of a password (sign in with just a code)</option>
              <option value="SECOND_FACTOR">After the password (extra safety check)</option>
            </Select>
          </div>
        )}
        <Row title="Google" hint={settings.google.clientId ? "People can use their Google account." : "Add your Google details first (below)."} control={<Switch label="Google sign-in" checked={m.google} onChange={(v) => setM({ ...m, google: v })} />} />
        <div className="flex justify-end">
          <Button disabled={pending} onClick={() => run("methods", () => saveAuthMethods({ ...m, otpAs: m.emailOtp ? (m.otpAs === "OFF" ? "LOGIN" : m.otpAs) : "OFF" }), "Sign-in methods saved")}>{busy("methods") && <Loader2 size={16} className="animate-spin" aria-hidden />} Save methods</Button>
        </div>
      </Section>

      <Section title="Google sign-in details" hint="Create an OAuth client in Google Cloud Console, then paste its Client ID and secret here.">
        {settings.google.fromEnv && <Badge tone="neutral">Set on the server, so changes here are ignored</Badge>}
        <Field label="Client ID" id="g-id" error={fe.clientId}><Input id="g-id" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="1234-abc.apps.googleusercontent.com" autoComplete="off" spellCheck={false} /></Field>
        <Field label="Client secret" id="g-secret" error={fe.clientSecret}>
          {replaceSecret ? (
            <Input id="g-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Paste the secret" autoComplete="off" />
          ) : (
            <div className="flex items-center gap-2"><Input id="g-secret" value={settings.google.secretHint ?? ""} readOnly aria-readonly /><Button variant="secondary" type="button" onClick={() => setReplaceSecret(true)}>Replace</Button></div>
          )}
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={pending} onClick={() => run("gtest", () => testGoogleCredentials(), "Google details look right", undefined)}>{busy("gtest") && <Loader2 size={16} className="animate-spin" aria-hidden />} Test</Button>
          <Button disabled={pending || !clientId} onClick={() => run("gsave", () => saveGoogleCredentials({ clientId, clientSecret: secret }), "Google details saved", () => { setSecret(""); setReplaceSecret(false); })}>{busy("gsave") && <Loader2 size={16} className="animate-spin" aria-hidden />} Save</Button>
        </div>
      </Section>

      <Section title="Email service" hint="Used for sign-in codes and password resets. We use Resend. Its free test mode only emails the account owner, so add your own domain there before inviting others.">
        <Field label="Provider" id="e-prov"><Select id="e-prov" value={provider} onChange={(e) => setProvider(e.target.value as "RESEND" | "NONE")}><option value="RESEND">Resend</option><option value="NONE">None</option></Select></Field>
        {provider === "RESEND" && (
          <>
            <Field label="Resend API key" id="e-key" error={fe.apiKey}>
              {replaceKey ? <Input id="e-key" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="re_..." autoComplete="off" /> : (
                <div className="flex items-center gap-2"><Input id="e-key" value={settings.email.keyHint ?? ""} readOnly aria-readonly /><Button variant="secondary" type="button" onClick={() => setReplaceKey(true)}>Replace</Button></div>
              )}
            </Field>
            <Field label="Send emails from" id="e-from" error={fe.from}><Input id="e-from" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="AdPilot <hello@yourbrand.com>" /></Field>
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={pending} onClick={() => run("etest", () => sendTestEmail(), "Test email sent to you")}>{busy("etest") && <Loader2 size={16} className="animate-spin" aria-hidden />} Send test email</Button>
          <Button disabled={pending} onClick={() => run("esave", () => saveEmailProvider({ provider, apiKey, from }), "Email service saved", () => { setApiKey(""); setReplaceKey(false); })}>{busy("esave") && <Loader2 size={16} className="animate-spin" aria-hidden />} Save</Button>
        </div>
      </Section>

      <Section title="Who can sign in" hint="Controls who may create an account or log in.">
        <Field label="Allowed people" id="s-mode">
          <Select id="s-mode" value={mode} onChange={(e) => setMode(e.target.value as SignupMode)}>
            <option value="OWNER_ONLY">Just me and people I invite</option>
            <option value="ALLOWLIST">Only these emails or domains</option>
            <option value="ANYONE">Anyone with an account</option>
          </Select>
        </Field>
        {mode === "ALLOWLIST" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Emails (one per line)" id="s-emails" error={fe.emails}><textarea id="s-emails" rows={4} value={emails} onChange={(e) => setEmails(e.target.value)} className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" /></Field>
            <Field label="Whole domains (like yourbrand.com)" id="s-domains" error={fe.domains}><textarea id="s-domains" rows={4} value={domains} onChange={(e) => setDomains(e.target.value)} className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" /></Field>
          </div>
        )}
        <div className="flex justify-end"><Button disabled={pending} onClick={() => run("signup", () => saveSignupPolicy({ mode, emails: split(emails), domains: split(domains) }), "Saved")}>{busy("signup") && <Loader2 size={16} className="animate-spin" aria-hidden />} Save</Button></div>
      </Section>

      <Section title="Links for your current address" hint={isLocal ? "You are running on your own computer. When you put AdPilot on a real domain, these links update by themselves." : "These follow your live domain automatically. Paste them into the apps you connect."}>
        <ul className="space-y-2.5 text-sm">
          {([
            ["Google sign-in", uris.googleSignIn],
            ["Google Ads connect", uris.googleAds],
            ["Meta connect", uris.meta],
            ["Shopify connect", uris.shopify],
            ["Shopify webhook", uris.shopifyWebhook],
          ] as const).map(([label, url]) => (
            <li key={label} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between"><span className="text-muted">{label}</span><CopyChip value={url} label={`${label} link`} /></li>
          ))}
        </ul>
      </Section>

      <p className="px-1 text-xs text-muted">Sessions: you stay signed in for up to 30 days on each device. Changing a password signs that person out everywhere.</p>
    </div>
  );
}
