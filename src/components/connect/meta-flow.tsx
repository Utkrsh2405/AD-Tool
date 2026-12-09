"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  CheckButton, DeepLink, FlowShell, ResultBanner, SecretField, Step, StuckHelp, useFlowProgress,
} from "./kit";
import { checkMetaToken, connectMeta, chooseMetaPrimary, saveMetaApp, type MetaResult } from "@/server/connect/meta";
import { MetaAdvanced } from "./meta-advanced";

const PERMS = "ads_read, ads_management, business_management, catalog_management";

interface SyncInfo { status: string; progressPct: number | null }

function useSyncPoll(active: boolean) {
  const [s, setS] = useState<SyncInfo | null>(null);
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch("/api/sync/status", { cache: "no-store" });
        const j = (await r.json()) as { connections?: { platform: string; latestRun: SyncInfo | null }[] };
        const run = j.connections?.find((c) => c.platform === "META")?.latestRun;
        if (!stop && run) setS(run);
        if (run && ["SUCCEEDED", "FAILED", "SUCCESS", "ERROR"].includes(run.status)) return;
      } catch { /* retry */ }
      if (!stop) setTimeout(tick, 2500);
    };
    void tick();
    return () => { stop = true; };
  }, [active]);
  return s;
}

export function MetaFlow({ appUrl, onDone }: { appUrl: string; onDone?: () => void }) {
  const flow = useFlowProgress("meta");
  const step = Math.min(flow.step, 4);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<MetaResult | null>(null);
  const [primary, setPrimary] = useState<string>("");
  const [connected, setConnected] = useState<MetaResult | null>(null);
  const sync = useSyncPoll(!!connected);
  const tokenRef = useRef("");

  async function check() {
    setBusy(true);
    setRes(null);
    const r = await checkMetaToken(token);
    setBusy(false);
    setRes(r);
    if (r.ok && r.found) {
      tokenRef.current = token;
      const first = r.found.accounts.find((a) => a.usable);
      setPrimary(first?.id ?? "");
    }
  }

  async function finish() {
    setBusy(true);
    const r = await connectMeta({ token: tokenRef.current, primaryAdAccountId: primary || undefined });
    setBusy(false);
    setRes(r.ok ? null : r);
    if (r.ok) {
      setConnected(r);
      setToken("");
      tokenRef.current = "";
      flow.complete(3, 4);
    }
  }

  async function changePrimary(id: string) {
    setPrimary(id);
    if (connected) await chooseMetaPrimary(id);
  }

  const found = (connected ?? res)?.found;

  return (
    <div className="space-y-4">
      <FlowShell title="Connect Meta (Facebook and Instagram ads)" minutes={8} intro="No coding. You paste one key at the end.">
        <Step n={1} title="Create a free Meta app" time="2 min" active={step === 1} done={flow.isDone(1)} summary="App created" onEdit={() => flow.goTo(1)}>
          <p>Meta needs a small app to give us a key. It stays private to you.</p>
          <p className="text-muted">Choose the business type. For what it should do, pick &quot;Create &amp; manage ads with Marketing API&quot;.</p>
          <DeepLink href="https://developers.facebook.com/apps/creation/">Open Meta for Developers</DeepLink>
          <div><Button type="button" onClick={() => flow.complete(1)}>I created the app</Button></div>
        </Step>

        <Step n={2} title="Make a system user and give it your ad account" time="3 min" active={step === 2} done={flow.isDone(2)} summary="System user ready" onEdit={() => flow.goTo(2)}>
          <p>In Business Settings, go to Users, then System users, then Add. Pick the Admin role.</p>
          <p>Then click Add assets and give it full control of your ad account. Add your catalog and Page if you have them.</p>
          <DeepLink href="https://business.facebook.com/settings/system-users">Open Business Settings</DeepLink>
          <div className="flex gap-2">
            <Button type="button" onClick={() => flow.complete(2)}>Done, next</Button>
            <Button type="button" variant="ghost" onClick={() => flow.goTo(1)}>Back</Button>
          </div>
        </Step>

        <Step n={3} title="Make the key and paste it here" time="2 min" active={step === 3} done={flow.isDone(3) && !!connected} summary={connected?.message ?? "Connected"} onEdit={() => flow.goTo(3)}>
          <p>Click Generate new token on that system user and choose your app. Tick all four: <span className="font-mono text-xs">{PERMS}</span>.</p>
          <p className="text-muted">Meta shows the key only once. Copy it straight away.</p>
          <SecretField label="Meta key" value={token} onChange={(v) => { setToken(v); setRes(null); }} placeholder="Starts with EAA..." disabled={busy} />
          <CheckButton onClick={check} loading={busy && !res} disabled={!token.trim()}>Check my key</CheckButton>

          {res && !res.ok && <ResultBanner kind="error" details={res.technical}>{res.message}</ResultBanner>}
          {res?.ok && found && (
            <div className="space-y-3">
              <ResultBanner kind="success">{res.message}</ResultBanner>
              {found.missingPermissions.length > 0 && (
                <ResultBanner kind="info">
                  <p className="font-medium">Some permissions are missing. Reporting still works.</p>
                  <ul className="mt-1 list-disc pl-4 text-muted">{found.permissionNotes.map((n) => <li key={n}>{n}</li>)}</ul>
                </ResultBanner>
              )}
              <AccountPicker accounts={found.accounts} value={primary} onChange={changePrimary} />
              <Button type="button" onClick={finish} disabled={busy || !primary}>{busy ? "Connecting..." : "Connect this ad account"}</Button>
            </div>
          )}
          <div><Button type="button" variant="ghost" onClick={() => flow.goTo(2)}>Back</Button></div>
        </Step>

        <Step n={4} title="Connected" active={step === 4 && !!connected} done={!!connected}>
          {connected && (
            <div className="space-y-3">
              <ResultBanner kind="success">{connected.message}</ResultBanner>
              {connected.found && (
                <p className="text-muted">
                  {connected.found.accounts.length} ad account{connected.found.accounts.length === 1 ? "" : "s"} · {connected.found.pixels} pixel{connected.found.pixels === 1 ? "" : "s"} · {connected.found.catalogs} catalog{connected.found.catalogs === 1 ? "" : "s"}
                </p>
              )}
              {connected.found && connected.found.accounts.length > 1 && (
                <AccountPicker accounts={connected.found.accounts} value={primary} onChange={changePrimary} label="Main ad account" />
              )}
              <div>
                <div className="mb-1 text-xs font-medium text-muted">First sync</div>
                <div className="h-2 overflow-hidden rounded-full bg-surface2" role="progressbar" aria-valuenow={sync?.progressPct ?? 0} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full bg-accent transition-all" style={{ width: `${sync?.progressPct ?? 5}%` }} />
                </div>
                <div className="mt-1 text-xs text-muted">{sync?.status ?? "Starting"}. You can leave this page, it keeps going.</div>
              </div>
              <Button type="button" onClick={() => { flow.reset(); if (onDone) onDone(); else window.location.assign("/overview"); }}>Go to dashboard</Button>
            </div>
          )}
        </Step>
      </FlowShell>

      <MetaAdvanced appUrl={appUrl} saveApp={saveMetaApp} />

      <StuckHelp
        items={[
          { q: "I cannot find Create app", a: "Log in to developers.facebook.com with the Facebook account that manages your ads, then click My Apps, then Create app." },
          { q: "My ad account is not listed", a: "Open the system user in Business Settings, click Add assets, choose Ad accounts, and give it full control. Then paste the key again." },
          { q: "Meta says the key is invalid", a: "Copy the whole key with no spaces. If it still fails, generate a new one." },
          { q: "Does it cost anything?", a: "No. The app is free and we only read your results unless you later choose to launch ads from here." },
        ]}
      />
    </div>
  );
}

function AccountPicker({ accounts, value, onChange, label = "Choose your main ad account" }: {
  accounts: { id: string; name: string; currency: string; status: string; usable: boolean }[];
  value: string; onChange: (id: string) => void; label?: string;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-xs font-medium text-muted">{label}</legend>
      {accounts.map((a) => (
        <label key={a.id} className={`flex items-center gap-2 rounded-lg border border-border px-3 py-2 ${a.usable ? "cursor-pointer hover:bg-surface2" : "opacity-50"}`}>
          <input type="radio" name="meta-primary" value={a.id} disabled={!a.usable} checked={value === a.id} onChange={() => onChange(a.id)} />
          <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
          <span className="text-xs text-muted">{a.currency} · {a.status}</span>
        </label>
      ))}
    </fieldset>
  );
}
