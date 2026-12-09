import type { ReactNode } from "react";

import { Facebook } from "lucide-react";
import { getShell } from "@/server/meta-studio/loaders";
import { SectionNav } from "@/components/meta-studio/section-nav";
import { ConnectEmpty } from "@/components/meta-studio/connect-empty";
import { SimulatedBadge } from "@/components/studio";
import { Badge } from "@/components/ui/badge";

export const dynamic = "force-dynamic";


export default async function MetaAdsLayout({ children }: { children: ReactNode }) {
  const shell = await getShell();
  if (!shell.acct) {
    return (
      <div className="space-y-6">
        <Header />
        <ConnectEmpty canDemo={shell.canAdmin} />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <Header acctName={shell.acct.name} demo={shell.acct.demo} canEdit={shell.canEdit} />
      <SectionNav />
      <div>{children}</div>
    </div>
  );
}

function Header({ acctName, demo, canEdit }: { acctName?: string; demo?: boolean; canEdit?: boolean }) {
  return (
    <header className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/20 bg-accent/5 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accentFg" aria-hidden><Facebook size={20} /></span>
      <div className="min-w-0 flex-1">
        <h1 className="text-lg font-semibold tracking-tight">Meta Ads Studio</h1>
        <p className="text-sm text-muted">Audiences, products and campaigns for Facebook and Instagram, in plain English.</p>
      </div>
      {acctName && (
        <div className="flex items-center gap-2 text-sm">
          <span className="max-w-[14rem] truncate text-muted" title={acctName}>{acctName}</span>
          {demo && <SimulatedBadge />}
          {canEdit === false && <Badge tone="neutral">View only</Badge>}
        </div>
      )}
    </header>
  );
}
