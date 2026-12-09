"use client";
import { useCallback, useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export type ThemeChoice = "system" | "light" | "dark";

function read(): ThemeChoice {
  try {
    const t = localStorage.getItem("theme");
    if (t === "light" || t === "dark") return t;
  } catch { /* storage blocked */ }
  return "system";
}

export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.add("theme-switching");
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
  void root.offsetHeight; // flush styles while transitions are off
  window.setTimeout(() => root.classList.remove("theme-switching"), 60);
}

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", choice);
  } catch { /* ignore */ }
  applyTheme(choice);
  window.dispatchEvent(new CustomEvent("themechange", { detail: choice }));
}

export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>("system");
  useEffect(() => {
    setChoice(read());
    const onChange = () => setChoice(read());
    window.addEventListener("themechange", onChange);
    window.addEventListener("storage", onChange);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onMq = () => { if (read() === "system") applyTheme("system"); };
    mq.addEventListener("change", onMq);
    return () => {
      window.removeEventListener("themechange", onChange);
      window.removeEventListener("storage", onChange);
      mq.removeEventListener("change", onMq);
    };
  }, []);
  const set = useCallback((c: ThemeChoice) => { setChoice(c); setTheme(c); }, []);
  return [choice, set] as const;
}

const OPTS: { v: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { v: "system", label: "System", Icon: Monitor },
  { v: "light", label: "Light", Icon: Sun },
  { v: "dark", label: "Dark", Icon: Moon },
];

export function ThemeToggle({ className }: { className?: string }) {
  const [choice, set] = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className={cn("inline-flex rounded-lg border border-border bg-surface2 p-0.5", className)}>
      {OPTS.map(({ v, label, Icon }) => (
        <button
          key={v}
          role="radio"
          aria-checked={choice === v}
          aria-label={label}
          title={label}
          onClick={() => set(v)}
          className={cn(
            "rounded-md p-1.5 transition-colors",
            choice === v ? "bg-card text-fg shadow-sm" : "text-muted hover:text-fg",
          )}
        >
          <Icon size={14} />
        </button>
      ))}
    </div>
  );
}
