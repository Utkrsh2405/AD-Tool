import { Suspense, type ReactNode } from "react";
import { CreativeManagerSubnav } from "@/components/creative-manager/subnav/subnav";

export default function CreativeManagerLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <Suspense fallback={<div className="mb-4 h-11 border-b border-border" aria-hidden />}>
        <CreativeManagerSubnav />
      </Suspense>
      {children}
    </div>
  );
}
