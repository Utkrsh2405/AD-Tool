"use client";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { SyncProgress, type SyncItem } from "@/components/sync-progress";
import { checkShopifyStore, validateShopify, connectShopify, type ShopifyResult } from "@/server/connect/shopify";
import { normalizeShopHandle, SHOPIFY_RECOMMENDED_SCOPES } from "@/server/connect/shopify-helpers";

const KEY = "adpilot.connect.shopify";
const SCOPES = SHOPIFY_RECOMMENDED_SCOPES.join(",");
const inputCls =
  "w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-fg placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-ring";

function Step({ n, title, active, done, summary, onEdit, children }: {
  n: number; title: string; active: boolean; done: boolean; summary?: string; onEdit?: () => void; children: ReactNode;
}) {
  return (
    <li className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-center gap-3">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done ? "bg-success text-accentFg" : active ? "bg-accent text-accentFg" : "bg-surface2 text-muted"}`}>
          {done ? <Check className="h-4 w-4" aria-hidden /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{title}</p>
          {done && !active && summary && <p className="truncate text-xs text-muted">{summary}</p>}
        </div>
        {done && !active && onEdit && <button type="button" onClick={onEdit} className="text-xs text-accent underline">Edit</button>}
      </div>
      {active && <div className="mt-3 space-y-3 pl-10 text-sm">{children}</div>}
    </li>
  );
}

function CopyBox({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1 text-xs text-muted">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md bg-surface2 px-2 py-1.5 text-xs">{value}</code>
        <Button type="button" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(value); toast.success("Copied"); }}>
          <Copy className="mr-1 h-4 w-4" aria-hidden /> Copy
        </Button>
      </div>
    </div>
  );
}

function Banner({ r }: { r: { ok: boolean; message: string } | null }) {
  if (!r) return null;
  return (
    <p role="status" className={`rounded-md border px-3 py-2 text-sm ${r.ok ? "border-success text-success" : "border-danger text-danger"}`}>{r.message}</p>
  );
}

function Deep({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm text-accent hover:bg-surface2">
      {children} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
    </a>
  );
}

export function ShopifyFlow({ onConnected }: { onConnected?: () => void }) {
  const [step, setStep] = useState(1);
  const [done, setDone] = useState(0); // number of completed steps
  const [shopInput, setShopInput] = useState("");
  const [handle, setHandle] = useState("");
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [legacy, setLegacy] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [useLegacy, setUseLegacy] = useState(false);
  const [oauth, setOauth] = useState(false);
  const [res, setRes] = useState<ShopifyResult | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [final, setFinal] = useState<ShopifyResult | null>(null);
  const [sync, setSync] = useState<SyncItem | null>(null);
  const [pending, start] = useTransition();

  // Progress persists (store name + step only, never secrets).
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as { handle?: string; step?: number } | null;
      if (s?.handle) { setHandle(s.handle); setShopInput(s.handle); setStep(Math.min(s.step ?? 2, 5)); setDone(Math.min((s.step ?? 2) - 1, 4)); }
    } catch { /* ignore */ }
  }, []);
  const save = (h: string, s: number) => { try { localStorage.setItem(KEY, JSON.stringify({ handle: h, step: s })); } catch { /* ignore */ } };
  const go = (to: number) => { setStep(to); setDone((d) => Math.max(d, to - 1)); save(handle || (normalizeShopHandle(shopInput) ?? ""), to); };

  useEffect(() => {
    if (!final?.connectionId) return;
    let alive = true;
    const tick = async () => {
      try {
        const j = (await (await fetch("/api/sync/status", { cache: "no-store" })).json()) as {
          connections: { platform: string; latestRun: { status: string; progressPct: number; rowsUpserted: number; error?: string | null } | null }[];
        };
        const c = j.connections.find((x) => x.platform === "SHOPIFY");
        if (alive && c?.latestRun) setSync({ platform: "SHOPIFY", ...c.latestRun });
      } catch { /* retry */ }
    };
    void tick();
    const t = setInterval(tick, 3000);
    return () => { alive = false; clearInterval(t); };
  }, [final?.connectionId]);

  const checkStore = () =>
    start(async () => {
      const r = await checkShopifyStore(shopInput);
      setMsg(r);
      if (r.ok && r.handle) { setHandle(r.handle); setOauth(!!r.oauthAvailable); setDone(1); setStep(2); save(r.handle, 2); setMsg(null); }
    });

  const creds = { shop: handle, ...(useLegacy ? { legacyToken: legacy } : { clientId, clientSecret: secret }) };
  const check = () => start(async () => { const r = await validateShopify(creds); setRes(r); setMsg(r); });
  const connect = () =>
    start(async () => {
      const r = await connectShopify(creds);
      setMsg(r);
      setRes(r);
      if (r.ok) {
        setSecret(""); setLegacy(""); setClientId(""); // never keep secrets in memory after submit
        setFinal(r); setDone(5); setStep(6);
        try { localStorage.removeItem(KEY); } catch { /* ignore */ }
        onConnected?.();
      }
    });

  const dash = "https://dev.shopify.com/dashboard/";
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">About 5 minutes. You only need your Shopify login — no developer account.</p>
      <ol className="space-y-3">
        <Step n={1} title="Your store name" active={step === 1} done={done >= 1} summary={`${handle}.myshopify.com`} onEdit={() => setStep(1)}>
          <p>Type your store name, like <b>terra-luna-india</b>. You can paste your admin link too.</p>
          <input className={inputCls} value={shopInput} onChange={(e) => setShopInput(e.target.value)} placeholder="terra-luna-india" aria-label="Store name"
            onKeyDown={(e) => { if (e.key === "Enter") checkStore(); }} />
          <Button type="button" onClick={checkStore} disabled={pending || !shopInput.trim()}>
            {pending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />} Check store
          </Button>
          <Banner r={msg} />
        </Step>

        <Step n={2} title="Create a free app in your Shopify account" active={step === 2} done={done >= 2} summary="App created" onEdit={() => setStep(2)}>
          <p>Sign in with your store owner login. Pick your store, then click <b>Create app</b>, choose <b>Start from Dev Dashboard</b>, name it <b>AdPilot</b> and click Create.</p>
          <Deep href={dash}>Open Shopify Dev Dashboard</Deep>
          <div><Button type="button" onClick={() => go(3)}>I created the app</Button></div>
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">Cannot see your store there?</summary>
            <p className="mt-1">Make sure you are signed in with the login that owns the store, then use the organization picker at the top left.</p>
          </details>
        </Step>

        <Step n={3} title="Give the app read-only access" active={step === 3} done={done >= 3} summary="Permissions set and released" onEdit={() => setStep(3)}>
          <p>In your app open <b>Versions</b>, paste these permissions into <b>Scopes</b>, leave redirect URLs empty, then click <b>Release</b>.</p>
          <CopyBox label="Copy all permissions" value={SCOPES} />
          <div><Button type="button" onClick={() => go(4)}>Released</Button></div>
        </Step>

        <Step n={4} title="Install the app on your store" active={step === 4} done={done >= 4} summary="Installed" onEdit={() => setStep(4)}>
          <p>Open your app, click <b>Install app</b>, choose your store and click Install. Then open <b>Settings</b> in the app.</p>
          <div><Button type="button" onClick={() => go(5)}>Installed</Button></div>
        </Step>

        <Step n={5} title={useLegacy ? "Paste your Admin API token" : "Paste your Client ID and Client secret"} active={step === 5} done={done >= 5} summary="Checked" onEdit={() => setStep(5)}>
          {useLegacy ? (
            <>
              <p>Paste the token that starts with <b>shpat_</b> from your older custom app.</p>
              <input className={inputCls} type="password" autoComplete="off" value={legacy} onChange={(e) => setLegacy(e.target.value)} placeholder="shpat_..." aria-label="Admin API token" />
            </>
          ) : (
            <>
              <p>Copy both from the app&apos;s <b>Settings</b> page. We keep them encrypted.</p>
              <input className={inputCls} autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Client ID" aria-label="Client ID" />
              <div className="relative">
                <input className={`${inputCls} pr-10`} type={showSecret ? "text" : "password"} autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="Client secret" aria-label="Client secret" />
                <button type="button" onClick={() => setShowSecret((v) => !v)} className="absolute right-2 top-2 text-muted" aria-label={showSecret ? "Hide secret" : "Show secret"}>
                  {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={check} disabled={pending}>
              {pending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />} Check
            </Button>
            <Button type="button" onClick={connect} disabled={pending || !res?.ok}>Connect store</Button>
          </div>
          <Banner r={msg} />
          <button type="button" className="text-xs text-muted underline" onClick={() => { setUseLegacy((v) => !v); setMsg(null); setRes(null); }}>
            {useLegacy ? "Use Client ID and secret instead" : "I already have an older shpat_ token"}
          </button>
          {oauth && handle && (
            <a className="block text-xs text-accent underline" href={`/api/connect/shopify/start?shop=${encodeURIComponent(handle + ".myshopify.com")}`}>Use one-click connect instead</a>
          )}
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">Stuck?</summary>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>&quot;Will not let this app connect&quot;: the app must be created in your store&apos;s own organization.</li>
              <li>Missing permissions: add them in a new version, click Release, and approve the update in your store.</li>
              <li>No old orders? Add <code>read_all_orders</code> too.</li>
            </ul>
          </details>
        </Step>

        <Step n={6} title="Connected" active={step === 6} done={!!final} summary={final?.found?.name} >
          {final && (
            <>
              <p className="font-medium text-success">Connected ✓ {final.found?.name} · {final.found?.currency} · {final.found?.timezone}</p>
              <p className="text-muted">{final.message}</p>
              {sync && <SyncProgress item={sync} />}
              <Link href="/overview" className="inline-block rounded-md bg-accent px-4 py-2 text-sm font-medium text-accentFg">Go to dashboard</Link>
            </>
          )}
        </Step>
      </ol>
    </div>
  );
}

export function ShopifyFlowCard() {
  return <Card className="p-4"><ShopifyFlow /></Card>;
}
