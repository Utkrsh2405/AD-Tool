import { Suspense, type ReactNode } from "react";
import { CampaignManagerSubnav } from "@/components/campaign-manager/subnav/subnav";
import { PlatformToggle } from "@/components/campaign-manager/platform-toggle/platform-toggle";

export default function CampaignManagerLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <Suspense fallback={<div className="mb-4 h-11 border-b border-border" aria-hidden />}>
        <CampaignManagerSubnav />
        <PlatformToggle />
      </Suspense>
      {children}
    </div>
  );
}
