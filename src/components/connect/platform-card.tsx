"use client";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import { stateBadge } from "./state-badge";
import type { HubPlatformStatus, Slug } from "@/server/connect/status";

const PROMISE: Record<Slug, string> = {
  shopify: "See your orders and products",
  meta: "See ad spend and results",
  google: "See Google Ads and Shopping",
};
const NAME: Record<Slug, string> = { shopify: "Shopify", meta: "Meta (Facebook and Instagram)", google: "Google Ads" };

export function PlatformGlyph({ slug, size = 28 }: { slug: Slug; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true, className: "shrink-0 text-accent" } as const;
  if (slug === "shopify")
    return (
      <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 8h14l-1 12H6L5 8Z" /><path d="M9 8a3 3 0 0 1 6 0" />
      </svg>
    );
  if (slug === "meta")
    return (
      <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="M3 15c0-4 2.2-8 4.5-8 3 0 5 10 9 10 2.2 0 4.5-3 4.5-5.5 0-2.5-1.5-4.5-3.2-4.5C15 7 12.5 17 9 17c-3 0-6-1-6-2Z" />
      </svg>
    );
  return (
    <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 18 11 5" /><path d="m13 6 7 12" /><circle cx="6" cy="18" r="2" />
    </svg>
  );
}

export function PlatformCard({ status, step, optional, onOpen, disabled, compact }: {
  status: HubPlatformStatus; step: number; optional?: boolean; onOpen: () => void; disabled?: boolean; compact?: boolean;
}) {
  const b = stateBadge(status.state);
  const ok = status.state === "connected";
  const verb = ok ? "Manage" : status.state === "needs_reconnect" || status.state === "error" ? "Reconnect" : "Connect";
  return (
    <Card className={cn("flex flex-col gap-3", ok && "border-success/40", compact && "p-4")}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-surface2"><PlatformGlyph slug={status.slug} /></span>
          <div>
            <div className="text-xs text-muted">Step {step}{optional ? " · optional" : ""}</div>
            <h3 className="text-base font-semibold leading-tight">{NAME[status.slug]}</h3>
          </div>
        </div>
        <Badge tone={b.tone}>{ok && <Check size={12} className="mr-1" aria-hidden />}{b.label}</Badge>
      </div>
      <p className="text-sm text-muted">{PROMISE[status.slug]}</p>
      <p className="min-h-[1.25rem] truncate text-xs text-muted">
        {ok ? [status.accounts, status.lastSyncedAt ? `synced ${timeAgo(new Date(status.lastSyncedAt))}` : "first sync running"].filter(Boolean).join(" · ") : status.state === "demo" ? "Showing sample data" : ""}
      </p>
      <Button className="mt-auto w-full" variant={ok ? "secondary" : "primary"} onClick={onOpen} disabled={disabled}>{verb}</Button>
    </Card>
  );
}
