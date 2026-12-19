"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { signIn } from "next-auth/react";
import { ArrowRight, Check, Globe, Loader2, ShieldCheck, Sparkles, Store } from "lucide-react";
import { Button, buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { clientRedirectUris, redirectUrisFor, normalizeOrigin } from "@/lib/app-url";
import type { SetupStatus, SignupMode } from "@/lib/auth-setup/contract";
import { CopyField, ResultBanner, StuckHelp } from "@/components/connect/kit";
import { getSetupStatus } from "@/server/setup/status";
import { claimSetup } from "@/server/setup/claim";
import { saveSignupPolicy } from "@/server/setup/signup";
import { finishSetup } from "@/server/setup/finish";
import { saveUrlOverride } from "@/server/setup/url";
import { SignInStep } from "./sign-in-step";
import { Field, Meter, Panel, PasswordInput, strength } from "./ui";

const STEPS = ["Welcome", "App address", "Your account", "How people sign in", "Who can sign in", "Connect tools", "Done"] as const;

export function SetupWizard({ initial }: { initial: SetupStatus }) {
  const [status, setStatus] = useState(initial);
  const [step, setStep] = useState(initial.claimed ? 3 : 0);
  const [setupKey, setSetupKey] = useState("");
  const [override, setOverride] = useState(initial.settings.urlOverride ?? "");
  const [pw, setPw] = useState(""); // kept in memory only, to sign the owner in at the end
  const [loadErr, setLoadErr] = useState("");
  const head = useRef<HTMLHeadingElement>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await getSetupStatus());
      setLoadErr("");
    } catch {
      setLoadErr("We could not reach the server. Check your connection and try again.");
    }
  }, []);

  // Server is the source of truth: never sit on a step that needs an account without one.
  useEffect(() => { if (!status.claimed && step > 2) setStep(2); }, [status.claimed, step]);
  useEffect(() => { head.current?.focus(); window.scrollTo({ top: 0 }); }, [step]);

  const go = (n: number) => setStep(Math.max(0, Math.min(STEPS.length - 1, n)));
  const claimedUi = status.claimed;

  return (
    <div className="min-h-dvh bg-bg text-fg">
      <header className="border-b border-border bg-card/60 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <span className="flex items-center gap-2 text-sm font-semibold"><span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accentFg"><Sparkles size={13} aria-hidden /></span>AdPilot India</span>
          <span className="text-xs text-muted">First-time setup</span>
        </div>
      </header>
      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-6 lg:grid-cols-[220px_1fr] lg:py-10">
        <nav aria-label="Setup progress" className="lg:sticky lg:top-8 lg:self-start">
          <p className="text-xs text-muted lg:hidden" aria-live="polite">Step {step + 1} of {STEPS.length}: {STEPS[step]}</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface2 lg:hidden" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}>
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
          </div>
          <ol className="hidden space-y-1 lg:block">
            {STEPS.map((s, i) => {
              const reachable = i <= step || (claimedUi && i > 2) || i <= 2;
              return (
                <li key={s}>
                  <button type="button" disabled={!reachable || (i > 2 && !claimedUi)} onClick={() => go(i)} aria-current={i === step ? "step" : undefined}
                    className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed", i === step ? "bg-surface2 font-medium" : "text-muted hover:text-fg")}>
                    <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px]", i < step ? "border-success bg-success text-accentFg" : i === step ? "border-accent text-accent" : "border-border")}>
                      {i < step ? <Check size={11} aria-label="done" /> : i + 1}
                    </span>
                    {s}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <main className="min-w-0">
          <h1 ref={head} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">{TITLES[step]}</h1>
          <p className="mb-5 mt-1 text-sm text-muted">{SUBS[step]}</p>
          {loadErr && <div className="mb-4"><ResultBanner kind="error">{loadErr}</ResultBanner></div>}
          {!status.health.db && <div className="mb-4"><ResultBanner kind="error">The database is not reachable, so setup cannot save anything yet. Check your DATABASE_URL and refresh.</ResultBanner></div>}
          {step === 0 && <Welcome status={status} setupKey={setupKey} setSetupKey={setSetupKey} onNext={() => go(status.isLocalOrigin ? 2 : 1)} />}
          {step === 1 && <Address status={status} override={override} setOverride={setOverride} onBack={() => go(0)} onNext={() => go(2)} />}
          {step === 2 && <Account status={status} setupKey={setupKey} override={override} setPw={setPw} refresh={refresh} onBack={() => go(status.isLocalOrigin ? 0 : 1)} onNext={() => go(3)} />}
          {step === 3 && claimedUi && (
            <Panel className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">In a hurry? Keep the safe defaults. You can change them later in Settings.</p>
              <Button type="button" onClick={() => go(6)}>Skip to finish <ArrowRight size={14} aria-hidden /></Button>
            </Panel>
          )}
          {step === 3 && claimedUi && <SignInStep status={status} refresh={refresh} onBack={() => go(2)} onDone={() => go(4)} />}
          {step === 4 && claimedUi && <Who status={status} refresh={refresh} onBack={() => go(3)} onNext={() => go(5)} />}
          {step === 5 && claimedUi && <Tools onBack={() => go(4)} onNext={() => go(6)} />}
          {step === 6 && claimedUi && <Done status={status} pw={pw} onBack={() => go(5)} />}
        </main>
      </div>
    </div>
  );
}

const TITLES = ["Welcome to AdPilot", "Your app address", "Create your owner account", "How people sign in", "Who can sign in", "Connect your tools", "You are all set"];
const SUBS = [
  "About 5 minutes. We will set up your account, sign-in options and tools.",
  "The web address where your team opens AdPilot.",
  "You will be the owner. You can invite your team later.",
  "Pick the ways people prove it is really them.",
  "Decide who is allowed in. The safest choice is already selected.",
  "Link your shop and ad accounts, or do it later.",
  "Here is what is switched on.",
];

function Nav({ onBack, children }: { onBack?: () => void; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between pt-2">
      {onBack ? <Button type="button" variant="ghost" onClick={onBack}>Back</Button> : <span />}
      {children}
    </div>
  );
}

/* ---------- 0 Welcome ---------- */
function Welcome({ status, setupKey, setSetupKey, onNext }: { status: SetupStatus; setupKey: string; setSetupKey: (v: string) => void; onNext: () => void }) {
  const blocked = status.setupKeyMissing;
  function submit(e: FormEvent) { e.preventDefault(); if (!blocked && (!status.requiresSetupKey || setupKey.trim())) onNext(); }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Panel>
        <ul className="space-y-3 text-sm">
          {[["Create your owner account", "Email and password, kept safely scrambled."], ["Choose how people sign in", "Password, email code, Google. Your pick."], ["Connect Shopify and ad accounts", "Optional. You can do it later."]].map(([t, d]) => (
            <li key={t} className="flex gap-3"><Check size={16} className="mt-0.5 shrink-0 text-success" aria-hidden /><span><b className="font-medium">{t}.</b> <span className="text-muted">{d}</span></span></li>
          ))}
        </ul>
      </Panel>
      {blocked && (
        <ResultBanner kind="error">
          This app is live but not ready to be set up. Add a <b>SETUP_KEY</b> (any long secret you invent) in your Vercel project, under Settings, Environment Variables, then redeploy and refresh this page.
        </ResultBanner>
      )}
      {status.requiresSetupKey && !blocked && (
        <Panel>
          <div className="mb-2 flex items-center gap-2 text-sm font-medium"><ShieldCheck size={15} aria-hidden /> Setup key</div>
          <p className="mb-3 text-xs text-muted">This stops strangers from claiming a brand new site. Type the SETUP_KEY you added to your Vercel environment variables.</p>
          <Field label="Setup key" hint={status.adminEmailRestricted ? "Only the admin email set on this site can finish setup." : undefined}>
            <PasswordInput value={setupKey} onChange={setSetupKey} label="Setup key" autoComplete="off" />
          </Field>
        </Panel>
      )}
      {!status.requiresSetupKey && <p className="text-xs text-muted">You are on your own computer, so no setup key is needed.</p>}
      <Nav><Button type="submit" disabled={blocked || (status.requiresSetupKey && !setupKey.trim())}>Get started <ArrowRight size={14} aria-hidden /></Button></Nav>
    </form>
  );
}

/* ---------- 1 Address ---------- */
function Address({ status, override, setOverride, onBack, onNext }: { status: SetupStatus; override: string; setOverride: (v: string) => void; onBack: () => void; onNext: () => void }) {
  const [detected, setDetected] = useState(status.origin);
  useEffect(() => setDetected(clientRedirectUris().origin), []);
  const norm = override.trim() ? normalizeOrigin(override) : null;
  const bad = !!override.trim() && !norm;
  const live = status.requiresSetupKey && detected.startsWith("http://");
  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex items-start gap-3">
          <Globe size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />
          <div className="min-w-0">
            <p className="text-xs text-muted">We detected this address</p>
            <p className="break-all text-base font-semibold" data-testid="detected-origin">{detected}</p>
            <p className="mt-2 text-sm text-muted">This updates by itself when you add your own domain. Nothing to type here.</p>
          </div>
        </div>
      </Panel>
      {status.settings.appUrlEnv && <ResultBanner kind="error">APP_URL is set to {status.settings.appUrlEnv}. This is set in your environment and wins over everything — remove it on Vercel so your domain is detected automatically.</ResultBanner>}
      {live && <ResultBanner kind="error">This live site is on http, not https. Google and Shopify need https. Check your domain settings.</ResultBanner>}
      <details className="rounded-xl border border-border bg-card p-4 text-sm">
        <summary className="cursor-pointer select-none font-medium">Use a different address (optional)</summary>
        <div className="mt-3 space-y-2">
          <Field label="Address override" error={bad ? "Enter an address like https://app.yourbrand.com" : undefined} hint="Only needed if the detected address is wrong, for example behind a proxy. Leave empty for automatic.">
            <Input value={override} onChange={(e) => setOverride(e.target.value)} placeholder="https://app.yourbrand.com" aria-label="Address override" inputMode="url" />
          </Field>
          {norm && <CopyField label="Google sign-in address for this" value={redirectUrisFor(norm).googleSignIn} />}
        </div>
      </details>
      <StuckHelp items={[
        { q: "I changed my domain. What now?", a: "Open AdPilot at the new domain. The address updates by itself. Then add the new web addresses (shown in Settings, Connections and in the last step here) in Google, Meta and Shopify, because those services only trust addresses you list." },
        { q: "Will my team's links break?", a: "Old links keep working while the old domain still points here. Sign-in sessions on the old domain will ask for a new sign-in." },
      ]} />
      <Nav onBack={onBack}><Button onClick={onNext} disabled={bad}>Continue</Button></Nav>
    </div>
  );
}

/* ---------- 2 Account ---------- */
function Account({ status, setupKey, override, setPw, refresh, onBack, onNext }: { status: SetupStatus; setupKey: string; override: string; setPw: (v: string) => void; refresh: () => Promise<void>; onBack: () => void; onNext: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState(status.claimedEmail ?? "");
  const [pw, setPwLocal] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [fe, setFe] = useState<Record<string, string>>({});
  const exists = status.claimableEmails.includes(email.trim().toLowerCase());
  const mismatch = !!confirm && confirm !== pw;
  const weak = !!pw && !strength(pw).score;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(""); setFe({});
    if (pw !== confirm) return setFe({ confirm: "The two passwords do not match." });
    setBusy(true);
    const r = await claimSetup({ email, password: pw, name, setupKey });
    if (!r.ok) {
      setBusy(false);
      setFe(r.fieldErrors ?? {});
      setErr(r.fieldErrors?.setupKey ? "Your setup key was not accepted. Go back to the first step and re-enter it." : r.error);
      return;
    }
    setPw(pw);
    if (override.trim()) { const o = await saveUrlOverride(override); if (!o.ok) toast.error(o.error); }
    setPwLocal(""); setConfirm("");
    await refresh();
    setBusy(false);
    toast.success("Owner account ready");
    onNext();
  }

  if (status.claimed) {
    return (
      <div className="space-y-4">
        <ResultBanner kind="success">Owner account created for <b>{status.claimedEmail}</b>. You can continue where you left off.</ResultBanner>
        <Nav onBack={onBack}><Button onClick={onNext}>Continue <ArrowRight size={14} aria-hidden /></Button></Nav>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Panel className="space-y-4">
        <Field label="Your name (optional)"><Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" aria-label="Your name" maxLength={80} /></Field>
        <Field label="Email" error={fe.email}><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-label="Email" required /></Field>
        {status.claimableEmails.length > 0 && (
          <div className="text-xs text-muted">Accounts already here: {status.claimableEmails.map((m) => (
            <button key={m} type="button" onClick={() => setEmail(m)} className="mr-2 rounded px-1 text-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{m}</button>
          ))}</div>
        )}
        {exists && <ResultBanner kind="info">This email already has an account without a password. Continuing makes it the owner account and sets this password. Existing data stays.</ResultBanner>}
        <Field label="Password" error={fe.password}>
          <PasswordInput value={pw} onChange={setPwLocal} label="Password" invalid={!!fe.password || weak} />
          <Meter pw={pw} />
        </Field>
        <Field label="Confirm password" error={mismatch ? "The two passwords do not match." : fe.confirm}>
          <PasswordInput value={confirm} onChange={setConfirm} label="Confirm password" invalid={mismatch} />
        </Field>
      </Panel>
      {err && <ResultBanner kind="error">{err}</ResultBanner>}
      <Nav onBack={onBack}>
        <Button type="submit" disabled={busy || !email || !pw || mismatch || !confirm} aria-busy={busy}>{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{busy ? "Creating…" : "Create account"}</Button>
      </Nav>
    </form>
  );
}

/* ---------- 4 Who can sign in ---------- */
const MODES: { v: SignupMode; t: string; d: string }[] = [
  { v: "OWNER_ONLY", t: "Just me, and people I invite", d: "Safest. Nobody else can create an account." },
  { v: "ALLOWLIST", t: "Only these emails or company domains", d: "Good for a small team. Example: @yourbrand.com" },
  { v: "ANYONE", t: "Anyone who signs in", d: "Not recommended. Anybody with a Google or email account could join." },
];
function Who({ status, refresh, onBack, onNext }: { status: SetupStatus; refresh: () => Promise<void>; onBack: () => void; onNext: () => void }) {
  const s = status.settings.signup;
  const [mode, setMode] = useState<SignupMode>(s.mode);
  const [text, setText] = useState([...s.emails, ...s.domains.map((d) => `@${d}`)].join("\n"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setErr("");
    // Only the allowlist mode carries addresses; leftover text from another mode must not be validated or saved.
    const parts = mode === "ALLOWLIST" ? text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean) : [];
    const emails = parts.filter((p) => !p.startsWith("@") && p.includes("@"));
    const domains = parts.filter((p) => p.startsWith("@") || !p.includes("@"));
    setBusy(true);
    const r = await saveSignupPolicy({ mode, emails, domains });
    setBusy(false);
    if (!r.ok) return setErr(Object.values(r.fieldErrors ?? {})[0] ?? r.error);
    await refresh();
    onNext();
  }
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Who can sign in" className="space-y-2">
        {MODES.map((m) => (
          <button key={m.v} type="button" role="radio" aria-checked={mode === m.v} aria-labelledby={`mode-${m.v}-t`} aria-describedby={`mode-${m.v}-d`} onClick={() => { setMode(m.v); setErr(""); }}
            className={cn("flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", mode === m.v ? "border-accent bg-accent/5" : "border-border bg-card hover:bg-surface2")}>
            <span className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", mode === m.v ? "border-accent" : "border-border")}>{mode === m.v && <span className="h-2 w-2 rounded-full bg-accent" />}</span>
            <span><span id={`mode-${m.v}-t`} className="block text-sm font-medium">{m.t}</span><span id={`mode-${m.v}-d`} className="block text-xs text-muted">{m.d}</span></span>
          </button>
        ))}
      </div>
      {mode === "ALLOWLIST" && (
        <Field label="Allowed emails or domains" hint="One per line or separated by commas. A domain starts with @, like @yourbrand.com.">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label="Allowed emails or domains" placeholder={"priya@yourbrand.com\n@yourbrand.com"} className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25" />
        </Field>
      )}
      {mode === "ANYONE" && <ResultBanner kind="info">Anyone could create an account here. You can tighten this later in Settings.</ResultBanner>}
      {err && <ResultBanner kind="error">{err}</ResultBanner>}
      <Nav onBack={onBack}><Button onClick={save} disabled={busy} aria-busy={busy}>{busy ? "Saving…" : "Continue"}</Button></Nav>
    </div>
  );
}

/* ---------- 5 Tools ---------- */
const TOOLS = [
  { id: "shopify", name: "Shopify", d: "Orders, products and customers from your store." },
  { id: "meta", name: "Meta Ads", d: "Facebook and Instagram ad accounts." },
  { id: "google", name: "Google Ads", d: "Search and YouTube campaigns." },
];
function Tools({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">These open after setup finishes, so your account is ready first. You can pick &quot;Later&quot; for any of them.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {TOOLS.map((t) => (
          <Panel key={t.id} className="flex flex-col">
            <Store size={16} className="mb-2 text-muted" aria-hidden />
            <h3 className="text-sm font-semibold">{t.name}</h3>
            <p className="mb-3 mt-0.5 flex-1 text-xs text-muted">{t.d}</p>
            <ToolChoice id={t.id} name={t.name} />
          </Panel>
        ))}
      </div>
      <Panel className="flex items-center justify-between gap-3">
        <div><h3 className="text-sm font-semibold">No store yet?</h3><p className="text-xs text-muted">Explore with made-up sample data. You can remove it any time.</p></div>
        <ToolChoice id="sample" name="Sample data" sample />
      </Panel>
      <Nav onBack={onBack}><Button onClick={onNext}>Continue</Button></Nav>
    </div>
  );
}
function readTools(): Record<string, string> {
  try { return JSON.parse(sessionStorage.getItem("adpilot_setup_tools") ?? "{}"); } catch { return {}; }
}
function ToolChoice({ id, name, sample }: { id: string; name: string; sample?: boolean }) {
  const [v, setV] = useState("");
  useEffect(() => setV(readTools()[id] ?? ""), [id]);
  function pick(x: string) {
    setV(x);
    try { sessionStorage.setItem("adpilot_setup_tools", JSON.stringify({ ...readTools(), [id]: x })); } catch { /* private mode */ }
  }
  return (
    <div className="flex gap-2" role="group" aria-label={name}>
      <Button type="button" variant={v === "now" ? "primary" : "secondary"} aria-pressed={v === "now"} onClick={() => pick("now")} className="px-3 py-1.5">{sample ? "Use sample data" : v === "now" ? "Connect after setup" : "Connect now"}</Button>
      {!sample && <Button type="button" variant={v === "later" ? "primary" : "ghost"} aria-pressed={v === "later"} onClick={() => pick("later")} className="px-3 py-1.5">Later</Button>}
    </div>
  );
}

/* ---------- 6 Done ---------- */
function Done({ status, pw, onBack }: { status: SetupStatus; pw: string; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const m = status.settings.methods;
  const uris = clientRedirectUris();
  const [googleState, setGoogleState] = useState<string | null>(null);
  useEffect(() => { try { setGoogleState(sessionStorage.getItem("adpilot_google_check")); } catch { /* ignore */ } }, []);
  const rows: [string, boolean, string][] = [
    ["Email + password", true, "On"],
    ["Email code", m.emailOtp && m.otpAs !== "OFF", m.otpAs === "LOGIN" ? "Instead of password" : "After password"],
    ["Google sign-in", m.google, googleState === "ok" || status.settings.google.fromEnv ? "On" : googleState === "failed" ? "Saved, but the check failed. Fix it in Settings → Sign-in & security" : "Saved, but not checked. Check it in Settings → Sign-in & security"],
  ];
  const signup = status.settings.signup;

  async function finish() {
    setErr(""); setBusy(true);
    const tools = readTools();
    const r = await finishSetup();
    if (!r.ok) { setBusy(false); return setErr(r.error); }
    const nowTool = ["shopify", "meta", "google"].find((t) => tools[t] === "now");
    const dest = tools.sample === "now" ? "/settings/setup#demo" : nowTool ? `/settings/connections?connect=${nowTool}` : r.data.redirectTo;
    try { sessionStorage.removeItem("adpilot_setup_tools"); } catch { /* ignore */ }
    if (pw && !(m.emailOtp && m.otpAs === "SECOND_FACTOR")) {
      const s = await signIn("password", { email: status.claimedEmail ?? "", password: pw, redirect: false });
      if (!s?.error) { window.location.assign(dest); return; }
    }
    toast.info("Setup finished. Please sign in once.");
    window.location.assign("/login");
  }

  return (
    <div className="space-y-4">
      <Panel>
        <ul className="divide-y divide-border text-sm">
          {rows.map(([n, on, d]) => (
            <li key={n} className="flex items-center justify-between py-2 first:pt-0 last:pb-0"><span>{n}</span><span className={cn("min-w-0 text-right", on ? (d.startsWith("Saved") ? "text-warning" : "text-success") : "text-muted")}>{on ? d : "Off"}</span></li>
          ))}
          <li className="flex items-center justify-between py-2 last:pb-0"><span>Who can sign in</span><span className="text-muted">{signup.mode === "OWNER_ONLY" ? "Just you and invited people" : signup.mode === "ALLOWLIST" ? "Allowed list" : "Anyone"}</span></li>
        </ul>
      </Panel>
      <Panel>
        <h3 className="mb-2 text-sm font-semibold">Next steps</h3>
        <ul className="space-y-1.5 text-sm text-muted">
          <li>Connect your Shopify store and ad accounts (Settings, Connections).</li>
          <li>Invite your team (Settings, Team).</li>
          <li>Check the sign-in options any time in Settings, Sign-in.</li>
        </ul>
      </Panel>
      <details className="rounded-xl border border-border bg-card p-4 text-sm">
        <summary className="cursor-pointer select-none font-medium">Going live on Vercel</summary>
        <div className="mt-3 space-y-3">
          <ol className="list-decimal space-y-1 pl-5 text-xs text-muted">
            <li>In Vercel, Settings, Environment Variables, add: DATABASE_URL, DIRECT_URL, AUTH_SECRET, ENCRYPTION_KEY_V1, PII_HASH_SALT, SETUP_KEY. Optional: ADMIN_EMAIL, REDIS_URL, CRON_SECRET.</li>
            <li>Do <b>not</b> add APP_URL or AUTH_URL. The address is detected by itself, also after you add a domain.</li>
            <li>After adding your domain, open AdPilot there and add these addresses in Google, Meta and Shopify (swap the domain):</li>
          </ol>
          <CopyField label="Google sign-in redirect (this address)" value={uris.googleSignIn} />
          <CopyField label="Google Ads redirect" value={uris.googleAds} />
          <CopyField label="Meta redirect" value={uris.meta} />
          <CopyField label="Shopify redirect" value={uris.shopify} />
        </div>
      </details>
      {err && <ResultBanner kind="error">{err}</ResultBanner>}
      <Nav onBack={onBack}>
        <button type="button" onClick={finish} disabled={busy} aria-busy={busy} className={buttonClass("primary")}>{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{busy ? "Finishing…" : "Go to dashboard"}</button>
      </Nav>
    </div>
  );
}
