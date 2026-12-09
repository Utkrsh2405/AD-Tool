"use client";
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { CheckButton, CopyField, DeepLink, FlowShell, ResultBanner, SecretField, Step, StuckHelp, useFlowProgress } from "./kit";
import { cleanClientId, normalizeCustomerId, validateClientId, validateClientSecret } from "@/server/connect/google-helpers";
import { checkGoogleDeveloperToken, chooseGooglePrimary, getGoogleSetupInfo, getGoogleSummary, saveGoogleApp, saveGoogleManagerId, type GoogleSummary } from "@/server/connect/google";
import { clientRedirectUris } from "@/lib/app-url";
import { GoogleSyncInline } from "./google-sync";

type Msg = { kind: "success" | "error" | "info"; text: string; fix?: string; detail?: string } | null;
type Fail = { ok: false; message: string; fix?: string; detail?: string };
const asErr = (r: Fail): Msg => ({ kind: "error", text: r.message, fix: r.fix, detail: r.detail });

function Banner({ m }: { m: Msg }) {
  if (!m) return null;
  return (
    <ResultBanner kind={m.kind} details={m.detail}>
      {m.text}
      {m.fix ? <span className="mt-0.5 block text-muted">{m.fix}</span> : null}
    </ResultBanner>
  );
}

export function GoogleFlow({ onSkip, doneHref = "/dashboard" }: { onSkip?: () => void; doneHref?: string }) {
  const p = useFlowProgress("google");
  const [redirect, setRedirect] = useState("");
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [mcc, setMcc] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [summary, setSummary] = useState<GoogleSummary | null>(null);

  useEffect(() => {
    setRedirect(clientRedirectUris().googleAds);
    void getGoogleSetupInfo().then((i) => setRedirect(i.redirectUri)).catch(() => {});
    void getGoogleSummary()
      .then((s) => {
        if ("connected" in s && s.connected) setSummary(s);
      })
      .catch(() => {});
  }, []);

  const step = summary?.connected ? 5 : p.step;
  const go = (n: number) => {
    setMsg(null);
    p.goTo(n);
  };

  async function saveApp() {
    const e = validateClientId(clientId) ?? validateClientSecret(secret);
    if (e) return setMsg({ kind: "error", text: e });
    setBusy(true);
    setMsg(null);
    const r = await saveGoogleApp({ clientId, clientSecret: secret });
    setBusy(false);
    if (!r.ok) return setMsg(asErr(r));
    setSecret(""); // never keep the secret around
    p.setValue("clientHint", `${cleanClientId(clientId).slice(0, 8)}...`);
    p.complete(3);
  }
  async function saveMcc() {
    const n = normalizeCustomerId(mcc);
    if (!n.ok) return setMsg({ kind: "error", text: n.message });
    setBusy(true);
    setMsg(null);
    const r = await saveGoogleManagerId(mcc);
    setBusy(false);
    if (!r.ok) return setMsg(asErr(r));
    p.setValue("mcc", n.value);
    p.complete(4);
  }
  async function checkAccess() {
    setBusy(true);
    setMsg(null);
    const r = await checkGoogleDeveloperToken();
    if (!r.ok) {
      setBusy(false);
      return setMsg(asErr(r));
    }
    const s = await getGoogleSummary({ rediscover: true });
    setBusy(false);
    if ("connected" in s) setSummary(s);
    setMsg({ kind: "success", text: r.message });
  }
  async function pick(id: string) {
    const r = await chooseGooglePrimary(id);
    if (!r.ok) return toast.error(r.message);
    const s = await getGoogleSummary();
    if ("connected" in s) setSummary(s);
  }

  return (
    <FlowShell title="Connect Google Ads" minutes={10} intro="Google needs a few one-time set-up steps. We will go slowly.">
      <Step n={1} title="Make a Google Cloud project" time="2 min" active={step === 1} done={p.isDone(1)} summary="Project ready, APIs on" onEdit={() => go(1)}>
        <p>Google Cloud is where Google gives you permission to connect. It is free for this.</p>
        <div className="flex flex-wrap gap-2">
          <DeepLink href="https://console.cloud.google.com/projectcreate">Open Google Cloud</DeepLink>
          <DeepLink href="https://console.cloud.google.com/flows/enableapi?apiid=googleads.googleapis.com">Turn on Google Ads API</DeepLink>
          <DeepLink href="https://console.cloud.google.com/flows/enableapi?apiid=merchantapi.googleapis.com">Turn on Merchant API</DeepLink>
        </div>
        <p className="text-xs text-muted">Make a new project just for AdPilot. Do not use a free-trial project: Google tends to turn those down later.</p>
        <Button onClick={() => p.complete(1)}>I did this, next</Button>
      </Step>

      <Step n={2} title="Allow yourself, and make a key" time="3 min" active={step === 2} done={p.isDone(2)} summary="Web application client created" onEdit={() => go(2)}>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Open the consent screen. Choose <b>External</b>, then under <b>Audience</b> add your own Google email as a <b>test user</b>.</li>
          <li>Open Credentials. Create an <b>OAuth client ID</b>, type <b>Web application</b>, and paste this redirect address.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <DeepLink href="https://console.cloud.google.com/auth/overview">Open consent screen</DeepLink>
          <DeepLink href="https://console.cloud.google.com/apis/credentials">Open Credentials</DeepLink>
        </div>
        <CopyField label="Redirect address" value={redirect} />
        <p className="text-xs text-muted">Google will say the app is unverified. That is normal for your own app: choose Advanced, then Go to app. In Testing mode Google asks you to reconnect every 7 days.</p>
        <Button onClick={() => p.complete(2)}>I made it, next</Button>
      </Step>

      <Step n={3} title="Paste your Client ID and secret" time="1 min" active={step === 3} done={p.isDone(3)} summary={p.values.clientHint ? `Saved ${p.values.clientHint}` : "Saved"} onEdit={() => go(3)}>
        <p>Google shows both after you create the client. Copy each one.</p>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Client ID</span>
          <Input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="123456-abc.apps.googleusercontent.com" autoComplete="off" spellCheck={false} />
        </label>
        <SecretField label="Client secret" value={secret} onChange={setSecret} placeholder="GOCSPX-..." />
        <Banner m={msg} />
        <CheckButton onClick={saveApp} loading={busy} disabled={!clientId || !secret}>Save and continue</CheckButton>
      </Step>

      <Step n={4} title="Allow real ad accounts" time="2 min" active={step === 4} done={p.isDone(4)} summary={p.values.mcc ? `Manager ${p.values.mcc}` : "Explorer applied"} onEdit={() => go(4)}>
        <p>Google no longer uses a developer token. Instead, apply for <b>Explorer</b> access on your project. It is usually approved automatically and is plenty for one store.</p>
        <DeepLink href="https://console.cloud.google.com/google/ads-apis/overview">Apply for Explorer access</DeepLink>
        <p className="text-xs text-muted">Until it is approved you can still connect, but Google only shows test accounts.</p>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Manager account ID (optional)</span>
          <Input value={mcc} onChange={(e) => setMcc(e.target.value)} placeholder="123-456-7890" inputMode="numeric" />
          <span className="mt-1 block text-xs text-muted">Only fill this if an agency manager account owns your ad account. Most stores leave it empty.</span>
        </label>
        <Banner m={msg} />
        <CheckButton onClick={saveMcc} loading={busy}>Continue</CheckButton>
      </Step>

      <Step n={5} title="Continue with Google" time="1 min" active={step === 5} done={!!summary?.connected} summary={summary?.email ?? undefined}>
        {!summary?.connected ? (
          <>
            <p>One click. Choose the Google account that owns your ads and approve everything it asks.</p>
            <a href="/api/connect/google/start" className={buttonClass("primary", "w-full py-3 text-base sm:w-auto")}>Continue with Google</a>
            <Banner m={msg} />
          </>
        ) : (
          <div className="space-y-3">
            <p className="flex items-center gap-2 font-medium text-success"><CheckCircle2 size={16} />Connected{summary.email ? ` as ${summary.email}` : ""}</p>
            {summary.needsReconnect && (
              <ResultBanner kind="info">Google access expired. <a className="underline" href="/api/connect/google/start">Reconnect</a></ResultBanner>
            )}
            {summary.adAccounts.length ? (
              <fieldset className="space-y-1.5">
                <legend className="mb-1 text-xs font-medium text-muted">
                  Found {summary.adAccounts.length} ad account{summary.adAccounts.length === 1 ? "" : "s"}. {summary.adAccounts.length > 1 ? "Pick your main one." : ""}
                </legend>
                {summary.adAccounts.map((a) => (
                  <label key={a.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2">
                    <input type="radio" name="g-primary" checked={a.isPrimary} onChange={() => pick(a.id)} />
                    <span className="flex-1">{a.name}</span>
                    <span className="text-xs text-muted">{a.externalId} · {a.currency}</span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <ResultBanner kind="info">No ad accounts found yet. If Explorer access is still pending, that is expected. Press Check connection later.</ResultBanner>
            )}
            <p className="text-xs text-muted">
              {summary.merchantCenters.length
                ? `Merchant Center found: ${summary.merchantCenters.map((m) => m.externalId).join(", ")}`
                : "No Merchant Center found. Product features will wait until you link one."}
            </p>
            <Banner m={msg} />
            <div className="flex flex-wrap gap-2">
              <CheckButton variant="secondary" onClick={checkAccess} loading={busy}>Check connection</CheckButton>
              <a href={doneHref} className={buttonClass("primary")}>Go to dashboard</a>
            </div>
            <GoogleSyncInline />
          </div>
        )}
      </Step>

      <li className="list-none space-y-3 pt-2">
        {onSkip && (
          <div className="rounded-xl border border-border px-4 py-3 text-sm">
            <p className="text-muted">Not ready? Everything else (your store, Meta, reports) works without Google. You can come back any time.</p>
            <Button variant="ghost" className="-ml-2 mt-1" onClick={onSkip}>Skip Google for now</Button>
          </div>
        )}
        <StuckHelp
          items={[
            { q: "Google says redirect_uri_mismatch", a: "Open your Client ID in Google Cloud and add the redirect address from step 2 exactly, then try again." },
            { q: "Google says access denied", a: "Add your Google email under Audience, Test users in step 2, then press Continue with Google." },
            { q: "Google asks me to reconnect every week", a: "That is Testing mode. It is safe. Press Continue with Google again. A Workspace account can pick Internal to avoid this." },
            { q: "No ad accounts show up", a: "Explorer access may still be pending, or your account sits under a manager. Add the manager ID in step 4." },
          ]}
        />
      </li>
    </FlowShell>
  );
}
