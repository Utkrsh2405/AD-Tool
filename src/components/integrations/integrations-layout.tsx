import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { PlatformGlyph } from "@/components/connect/platform-card";
import { stateBadge } from "@/components/connect/state-badge";
import { APPS, CATEGORIES } from "@/lib/integrations-hub/catalog";
import { timeAgo } from "@/lib/format";
import type { HubPlatformStatus } from "@/server/connect/status";
import { NotifyMe } from "./notify-me";

const APP_BADGE = { live: { tone: "success", label: "Live" }, beta: { tone: "beta", label: "Beta" }, soon: { tone: "soon", label: "Soon" } } as const;

export function IntegrationsLayout({ statuses, notifyMe, canEdit, canConnect }: {
  statuses: HubPlatformStatus[]; notifyMe: string[]; canEdit: boolean; canConnect: boolean;
}) {
  return (
    <div className="space-y-8">
      <p className="text-sm text-muted">Want reports in another currency? <Link href="/settings/report" className="text-accent underline">Set your report currency</Link>.</p>
      {CATEGORIES.map((cat) => (
        <section key={cat.id} aria-labelledby={`cat-${cat.id}`} className="space-y-3">
          <div>
            <h2 id={`cat-${cat.id}`} className="text-lg font-semibold">{cat.title}</h2>
            <p className="text-sm text-muted">{cat.blurb}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cat.tiles.map((t) => {
              const st = t.real ? statuses.find((s) => s.slug === t.real) : undefined;
              const badge = st ? stateBadge(st.state) : t.href ? null : { tone: "soon" as const, label: "Soon" };
              const isSoon = !t.real && !t.href;
              return (
                <Card key={t.id} className="flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    {t.real ? <PlatformGlyph slug={t.real} /> : null}
                    <div className="min-w-0 flex-1">
                      <h3 className="font-medium">{t.name}</h3>
                      <p className="mt-0.5 text-sm text-muted">{t.blurb}</p>
                    </div>
                    {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
                  </div>
                  <div className="mt-auto space-y-2">
                    {st && st.state !== "not_connected" && st.displayName && (
                      <p className="text-xs text-muted">{st.displayName}{st.lastSyncedAt ? ` · updated ${timeAgo(st.lastSyncedAt)}` : ""}</p>
                    )}
                    {t.real && (canConnect ? (
                      <Link href={`/settings/connections?connect=${t.real}`} className={buttonClass(st?.state === "connected" ? "secondary" : "primary", "w-full")}>
                        {st?.state === "connected" ? "Manage" : st?.state === "demo" ? "Connect for real" : st?.state === "needs_reconnect" ? "Reconnect" : "Connect"}
                      </Link>
                    ) : (
                      <p className="text-xs text-muted">Ask an admin to connect this.</p>
                    ))}
                    {t.href && <Link href={t.href} className={buttonClass("secondary", "w-full")}>{t.hrefLabel}</Link>}
                    {isSoon && (
                      <>
                        <p className="text-xs text-muted">Not available yet. Nothing is connected and no data is shown.</p>
                        <NotifyMe tile={t.id} name={t.name} initial={notifyMe.includes(t.id)} canEdit={canEdit} />
                      </>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      ))}

      <section id="apps" aria-labelledby="apps-h" className="space-y-3">
        <div>
          <h2 id="apps-h" className="text-lg font-semibold">Apps</h2>
          <p className="text-sm text-muted">Quick links to the parts of AdPilot India.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {APPS.map((a) => (
            <Card key={a.id} className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-medium">{a.name}</h3>
                <Badge tone={APP_BADGE[a.status].tone}>{APP_BADGE[a.status].label}</Badge>
              </div>
              <p className="text-sm text-muted">{a.blurb}</p>
              <Link href={a.href} className={buttonClass("secondary", "mt-auto w-full")} aria-label={`Open ${a.name}`}>Open</Link>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
