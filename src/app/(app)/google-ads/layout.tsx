import type { ReactNode } from "react";
import { GoogleSubnav } from "@/components/google-studio/subnav";

export default function GoogleAdsLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <GoogleSubnav />
      {children}
    </div>
  );
}
