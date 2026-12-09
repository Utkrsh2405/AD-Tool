"use client";
import { useId, useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";

/** Password input with show/hide and a caps-lock hint. */
export function PasswordField({ label, value, onChange, autoComplete = "current-password", error, hint, disabled, autoFocus, name }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: "current-password" | "new-password";
  error?: string | null;
  hint?: ReactNode;
  disabled?: boolean;
  autoFocus?: boolean;
  name?: string;
}) {
  const id = useId();
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={show ? "text" : "password"}
          value={value}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          disabled={disabled}
          aria-invalid={!!error || undefined}
          aria-describedby={`${id}-d`}
          onChange={(e) => onChange(e.target.value)}
          onKeyUp={(e) => setCaps(e.getModifierState?.("CapsLock") ?? false)}
          onBlur={() => setCaps(false)}
          className="pr-10"
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}
          aria-pressed={show}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      <div id={`${id}-d`} aria-live="polite" className="space-y-0.5 text-xs">
        {caps && <p className="text-warning">Caps Lock is on.</p>}
        {error ? <p className="text-danger">{error}</p> : hint ? <p className="text-muted">{hint}</p> : null}
      </div>
    </div>
  );
}

/** Simple meter. The server is the final judge (it also blocks common passwords). */
export function StrengthMeter({ password }: { password: string }) {
  if (!password) return null;
  const len = password.length;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  let score = len < 10 ? (len < 6 ? 0 : 1) : 2;
  if (len >= 10 && len >= 14 && classes >= 2) score = 3;
  if (len >= 18 || (len >= 14 && classes >= 3)) score = 4;
  const labels = ["Too weak", "Too short", "Okay", "Good", "Strong"];
  const tone = score <= 1 ? "bg-danger" : score === 2 ? "bg-warning" : "bg-success";
  return (
    <div className="space-y-1" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[0, 1, 2, 3].map((i) => <span key={i} className={`h-1 flex-1 rounded-full ${i < Math.max(score, 1) ? tone : "bg-border"}`} />)}
      </div>
      <p className="text-xs text-muted">{labels[score]}{len < 10 ? ` (use at least 10 characters, ${10 - len} more)` : ""}</p>
    </div>
  );
}
