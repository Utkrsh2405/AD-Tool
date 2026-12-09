"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { ArrowLeft, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs } from "@/components/ui/tabs";
import { requestLoginCode } from "@/server/auth-flows/request-code";
import { startPasswordLogin } from "@/server/auth-flows/password-login";
import type { LoginOptions } from "@/server/auth-flows/public";
import { OtpInput } from "./otp-input";
import { PasswordField } from "./password-field";
import { safeCallbackPath } from "./safe-redirect";
import { useCountdown } from "./use-countdown";

const LAST_KEY = "adpilot:last-signin-method";
const MAX_TRIES = 5;
type Method = "password" | "code";
type Step = "start" | "code";

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

function signInError(c: string | undefined, triesLeft?: number) {
  if (c === "rate_limited") return "Too many tries. Please wait a few minutes and try again.";
  if (c === "otp_invalid") {
    if (triesLeft !== undefined && triesLeft <= 0) return "Too many wrong codes. Ask for a new code.";
    return `That code is not right or has expired.${triesLeft !== undefined ? ` ${triesLeft} ${triesLeft === 1 ? "try" : "tries"} left.` : ""}`;
  }
  return "That email and password do not match. Please check and try again.";
}

export function LoginForm({ options, callbackUrl, notice }: { options: LoginOptions; callbackUrl: string; notice?: string | null }) {
  const methods: Method[] = [...(options.password ? (["password"] as const) : []), ...(options.codeLogin ? (["code"] as const) : [])];
  const [method, setMethod] = useState<Method>(methods[0] ?? "password");
  const [step, setStep] = useState<Step>("start");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<string | undefined>();
  const [devCode, setDevCode] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(MAX_TRIES);
  const { left, start } = useCountdown();

  useEffect(() => {
    try {
      const last = localStorage.getItem(LAST_KEY);
      if ((last === "password" || last === "code") && methods.includes(last)) setMethod(last);
    } catch { /* storage blocked */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const target = () => safeCallbackPath(callbackUrl, window.location.origin);
  const remember = (m: string) => { try { localStorage.setItem(LAST_KEY, m); } catch { /* ignore */ } };

  function pick(m: string) {
    setMethod(m as Method); setStep("start"); setError(null); setCode("");
    remember(m);
  }
  function done() {
    remember(method);
    window.location.assign(target());
  }

  async function submitStart(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      if (method === "code") {
        const r = await requestLoginCode(email, "LOGIN");
        if (!r.ok) return setError(r.error);
        start(r.data.cooldownSec); setDevCode(r.data.devCode); setTries(MAX_TRIES); setCode(""); setStep("code");
        return;
      }
      const r = await startPasswordLogin(email, password);
      if (!r.ok) return setError(r.error);
      if (r.data.needsCode) {
        setPending(r.data.pending); setDevCode(r.data.devCode); setTries(MAX_TRIES); setCode(""); start(60); setStep("code");
        return;
      }
      const res = await signIn("password", { email, password, redirect: false });
      if (res?.error) return setError(signInError((res as { code?: string }).code));
      done();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(value: string) {
    if (busy || value.length !== 6 || tries <= 0) return;
    setBusy(true); setError(null);
    try {
      const res = method === "code"
        ? await signIn("email-otp", { email, code: value, redirect: false })
        : await signIn("password", { email, pending, code: value, redirect: false });
      if (res?.error) {
        const c = (res as { code?: string }).code;
        const wrong = !c || c === "otp_invalid" || c === "invalid";
        const next = wrong ? tries - 1 : tries;
        setTries(next); setCode("");
        return setError(signInError(wrong ? "otp_invalid" : c, wrong ? next : undefined));
      }
      done();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (left > 0 || busy) return;
    setBusy(true); setError(null);
    try {
      if (method === "code") {
        const r = await requestLoginCode(email, "LOGIN");
        if (!r.ok) return setError(r.error);
        start(r.data.cooldownSec); setDevCode(r.data.devCode);
      } else {
        const r = await startPasswordLogin(email, password);
        if (!r.ok) return setError(r.error);
        setPending(r.data.pending); setDevCode(r.data.devCode); start(60);
      }
      setTries(MAX_TRIES); setCode("");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (step === "code") {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => { setStep("start"); setError(null); setCode(""); }} className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
          <ArrowLeft size={14} aria-hidden /> Back
        </button>
        <p className="flex items-start gap-2 text-sm text-muted">
          <Mail size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>We sent a 6-digit code to <strong className="break-all text-fg">{email}</strong>. It works for 10 minutes. Check spam if you do not see it.</span>
        </p>
        {devCode && <p role="status" className="rounded-lg bg-warning/15 px-3 py-2 text-xs text-warning">Local development only: your code is <strong className="font-mono text-sm tracking-widest">{devCode}</strong> (no email service is set up here).</p>}
        <OtpInput value={code} onChange={setCode} onComplete={submitCode} disabled={busy || tries <= 0} invalid={!!error} />
        <div aria-live="polite" className="min-h-4 text-xs">
          {error ? <p className="text-danger">{error}</p> : tries < MAX_TRIES ? <p className="text-muted">{tries} tries left</p> : null}
        </div>
        <Button type="button" className="w-full" disabled={busy || code.length !== 6 || tries <= 0} onClick={() => submitCode(code)}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden />} Sign in
        </Button>
        <p className="text-center text-xs text-muted">
          Did not get it?{" "}
          <button type="button" onClick={resend} disabled={left > 0 || busy} className="font-medium text-accent hover:underline disabled:text-muted disabled:no-underline">
            {left > 0 ? `Send again in ${left}s` : "Send a new code"}
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {notice && <p role="status" className="rounded-lg bg-success/15 px-3 py-2 text-sm text-success">{notice}</p>}
      {options.google && (
        <Button type="button" variant="secondary" className="w-full" disabled={busy} onClick={() => { remember("google"); void signIn("google", { redirectTo: target() }); }}>
          <GoogleMark /> Continue with Google
        </Button>
      )}
      {options.google && methods.length > 0 && (
        <div className="flex items-center gap-3 text-xs text-muted" aria-hidden><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
      )}
      {methods.length > 1 && <Tabs label="Sign-in method" value={method} onChange={pick} items={[{ id: "password", label: "Email + password" }, { id: "code", label: "Email me a code" }]} />}
      {methods.length > 0 && (
        <form onSubmit={submitStart} className="space-y-3" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="text-sm font-medium">Email</label>
            <Input id="login-email" type="email" inputMode="email" autoComplete="username" required placeholder="you@yourbrand.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {method === "password" && <PasswordField label="Password" value={password} onChange={setPassword} />}
          <div aria-live="polite" className="space-y-1 text-sm">
            {error && <p className="text-danger">{error}</p>}
            {error && method === "password" && (
              <p className="text-xs text-muted"><Link href="/forgot-password" className="font-medium text-accent hover:underline">Forgot password? Reset it with an email code</Link></p>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={busy || !email || (method === "password" && !password)}>
            {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
            {method === "password" ? "Sign in" : "Email me a code"}
          </Button>
          {method === "password" && !error && <p className="text-center text-xs"><Link href="/forgot-password" className="text-muted hover:text-fg hover:underline">Forgot password?</Link></p>}
          {method === "code" && <p className="text-center text-xs text-muted">We will email you a 6-digit code. No password needed.</p>}
        </form>
      )}
      {methods.length === 0 && !options.google && !options.devLogin && (
        <p role="alert" className="rounded-lg bg-warning/15 px-3 py-2 text-sm text-warning">No sign-in method is switched on yet. The owner needs to finish setup.</p>
      )}
    </div>
  );
}
