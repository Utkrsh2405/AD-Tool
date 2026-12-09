import { Suspense, type ReactNode } from "react";
import { OmniSubnav } from "@/components/omni/omni-subnav";

export default function OmniLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <Suspense fallback={<div className="mb-5 h-10 border-b border-border" aria-hidden />}><OmniSubnav /></Suspense>
      {children}
    </div>
  );
}
