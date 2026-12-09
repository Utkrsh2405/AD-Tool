"use client";
import { useState } from "react";
import { CheckButton, CopyField, ResultBanner, SecretField } from "./kit";

/** Small disclosure: one-click Facebook sign-in for people who already have App ID and Secret. */
export function MetaAdvanced({ appUrl, saveApp }: {
  appUrl: string;
  saveApp: (i: { appId: string; appSecret: string }) => Promise<{ ok: boolean; message: string }>;
}) {
  const [appId, setAppId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<{ ok: boolean; message: string } | null>(null);
  const redirect = `${appUrl.replace(/\/+$/, "")}/api/connect/meta/callback`;

  async function save() {
    setBusy(true);
    const out = await saveApp({ appId, appSecret: secret });
    setBusy(false);
    setSecret("");
    setR(out);
  }

  return (
    <details className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer select-none text-muted hover:text-fg">Advanced: sign in with Facebook instead</summary>
      <div className="mt-3 space-y-3">
        <p className="text-muted">This needs your App ID and App Secret and must be redone about every 60 days. The key above is easier.</p>
        <CopyField label="Redirect address to paste into Facebook Login settings" value={redirect} />
        <input
          value={appId}
          onChange={(e) => setAppId(e.target.value)}
          placeholder="App ID"
          aria-label="App ID"
          inputMode="numeric"
          className="w-full rounded-lg border border-border bg-card px-3 py-2 font-mono text-sm"
        />
        <SecretField label="App Secret" value={secret} onChange={setSecret} />
        <CheckButton onClick={save} loading={busy} disabled={!appId || !secret}>Save</CheckButton>
        {r && <ResultBanner kind={r.ok ? "success" : "error"}>{r.message}</ResultBanner>}
        {r?.ok && (
          <a href="/api/connect/meta/start" className="inline-flex rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accentFg">Continue with Facebook</a>
        )}
      </div>
    </details>
  );
}
