import type { ReactNode } from "react";
import { Rocket } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ThemeToggle } from "@/components/theme-toggle";

/** Centred card with the product mark, used by /login and /forgot-password. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center bg-surface2 px-4 py-10">
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="mb-6 flex items-center gap-2.5">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accentFg shadow-sm"><Rocket size={20} aria-hidden /></span>
        <span className="text-lg font-semibold tracking-tight">AdPilot India</span>
      </div>
      <Card className="w-full max-w-sm space-y-5 p-6 shadow-lg sm:p-8">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
        </div>
        {children}
      </Card>
      {footer && <div className="mt-5 max-w-sm text-center text-xs text-muted">{footer}</div>}
    </main>
  );
}
