"use client";
import { useEffect, useRef, useState, type ComponentType } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FlaskConical, Info } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { ConnectionActions } from "@/components/setup/connection-actions";
import { clearDemoData } from "@/server/demo/actions";
import type { HubPlatformStatus, Slug } from "@/server/connect/status";
import { Drawer } from "./kit";
import { PlatformCard } from "./platform-card";
import { ShopifyFlow } from "./shopify-flow";
import { MetaFlow } from "./meta-flow";
import { GoogleFlow } from "./google-flow";

const TITLE: Record<Slug, string> = { shopify: "Connect Shopify", meta: "Connect Meta", google: "Connect Google Ads" };
const ERRORS: Record<string, string> = {
  invalid_shop: "That store name does not look right. Use just the first part, like yourstore.",
  access_denied: "You cancelled the connection. Nothing was changed. Try again whenever you are ready.",
  admin_only: "Only an admin can connect accounts. Ask your admin to do this step.",
  not_configured: "Add your app keys first. This one needs a quick one-time setup, and the steps below walk you through it.",
  state_expired: "That took too long and the link expired. Please try again.",
  connect_failed: "We could not finish connecting. Please try the steps again.",
};

/** Superset of props the three flows accept; each flow reads the ones it needs. */
interface FlowProps { onConnected?: () => void; onDone?: () => void; onSkip?: () => void; initialError?: string; appUrl?: string; doneHref?: string }
const Shopify = ShopifyFlow as unknown as ComponentType<FlowProps>;
const Meta = MetaFlow as unknown as ComponentType<FlowProps>;
const Google = GoogleFlow as unknown as ComponentType<FlowProps>;

function isSlug(v: string | null | undefined): v is Slug { return v === "shopify" || v === "meta" || v === "google"; }

export function ConnectHub({ platforms, hasDemo, isAdmin, compact, initialConnect, initialError, onProgress, appUrl: appUrlProp = "" }: {
  appUrl?: string;
  platforms: HubPlatformStatus[];
  hasDemo: boolean;
  isAdmin: boolean;
  compact?: boolean;
  initialConnect?: string;
  initialError?: string;
  onProgress?: () => void;
}) {
  const router = useRouter();
  const appUrl = appUrlProp || (typeof window === "undefined" ? "" : window.location.origin);
  const [open, setOpen] = useState<Slug | null>(isSlug(initialConnect) ? initialConnect : null);
  const [err, setErr] = useState<string | undefined>(initialError);
  const [managing, setManaging] = useState<Record<string, boolean>>({});
  const [removeAfter, setRemoveAfter] = useState(true);
  const askedRef = useRef(false);

  // Clean ?connect= / ?error= from the URL so a refresh does not reopen the drawer.
  useEffect(() => {
    if (!initialConnect && !initialError) return;
    const u = new URL(window.location.href);
    u.searchParams.delete("connect"); u.searchParams.delete("error");
    window.history.replaceState(null, "", u.pathname + (u.search || ""));
  }, [initialConnect, initialError]);

  const by = (s: Slug) => platforms.find((p) => p.slug === s)!;

  function openFlow(s: Slug) { setErr(undefined); setOpen(s); }
  function close() { setOpen(null); setErr(undefined); setManaging({}); }

  function connected(s: Slug) {
    router.refresh();
    onProgress?.();
    if (s === "shopify" && hasDemo && removeAfter && !askedRef.current) {
      askedRef.current = true;
      toast.info("Your store is connected. Remove sample data now?", {
        duration: 15000,
        action: {
          label: "Remove sample data",
          onClick: async () => {
            const r = await clearDemoData();
            (r.ok ? toast.success : toast.error)(r.message);
            router.refresh();
          },
        },
      });
    }
  }

  const flowProps = (s: Slug): FlowProps => ({ onConnected: () => connected(s), onDone: () => connected(s), onSkip: close, appUrl, doneHref: "/overview", initialError: err ? ERRORS[err] ?? ERRORS.connect_failed : undefined });
  const cur = open ? by(open) : null;
  const showManage = !!cur && cur.state === "connected" && !managing[open!] && !err;

  return (
    <div className="space-y-5">
      {hasDemo && (
        <div className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <FlaskConical size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />
            <p>You are viewing sample data. Connect your real accounts below. Your sample data will be removed when your store connects (you can keep it).</p>
          </div>
          <div className="flex shrink-0 items-center gap-2 text-xs text-muted">
            <Switch checked={removeAfter} onChange={setRemoveAfter} label="Remove sample data after connecting" disabled={!isAdmin} />
            Remove sample data after connecting
          </div>
        </div>
      )}

      {!isAdmin && <p className="flex items-center gap-2 rounded-lg bg-surface2 px-3 py-2 text-sm text-muted"><Info size={14} aria-hidden />Only an admin can connect accounts. You can still see their status here.</p>}

      <div className={compact ? "grid gap-3 md:grid-cols-3" : "grid gap-4 md:grid-cols-3"}>
        {(["shopify", "meta", "google"] as const).map((s, i) => (
          <PlatformCard key={s} status={by(s)} step={i + 1} optional={s !== "shopify"} compact={compact} disabled={!isAdmin && by(s).state === "not_connected"} onOpen={() => openFlow(s)} />
        ))}
      </div>
      <p className="text-xs text-muted">Start with Shopify, then Meta, then Google. You can skip Meta or Google and add them later.</p>

      {!compact && (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div><span className="font-medium">Need a hand?</span> <span className="text-muted">Look around with sample data first. Nothing here touches a real account.</span></div>
          <Link href="/settings/setup#demo" className="font-medium text-accent hover:underline">Try with sample data</Link>
        </div>
      )}

      <Drawer open={!!open} onClose={close} title={open ? TITLE[open] : ""}>
        {open && showManage && cur && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">{TITLE[open].replace("Connect ", "")} is connected</h2>
            <p className="text-sm text-muted">{[cur.displayName, cur.accounts].filter(Boolean).join(" · ") || "Connected account"}</p>
            {cur.connectionId && <ConnectionActions connectionId={cur.connectionId} isAdmin={isAdmin} showTest />}
            {isAdmin && <Button variant="secondary" onClick={() => setManaging({ [open]: true })}>Connect a different account</Button>}
          </div>
        )}
        {open && !showManage && err && (
          <p role="alert" className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{ERRORS[err] ?? ERRORS.connect_failed}</p>
        )}
        {open === "shopify" && !showManage && <Shopify {...flowProps("shopify")} />}
        {open === "meta" && !showManage && <Meta {...flowProps("meta")} />}
        {open === "google" && !showManage && <Google {...flowProps("google")} />}
      </Drawer>
    </div>
  );
}
