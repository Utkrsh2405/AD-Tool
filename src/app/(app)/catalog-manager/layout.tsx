import { Suspense, type ReactNode } from "react";
import { CatalogSubnav } from "@/components/catalog-manager/subnav/catalog-subnav";

export default function CatalogManagerLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <Suspense fallback={<div className="mb-5 h-10 border-b border-border" aria-hidden />}>
        <CatalogSubnav />
      </Suspense>
      {children}
    </div>
  );
}
