import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { PLATFORM_LABEL, PLATFORM_SLUG } from "@/lib/utils";

export interface BrokenConnection {
  platform: "SHOPIFY" | "META" | "GOOGLE";
  lastError: string | null;
}

export function HealthBanner({ broken }: { broken: BrokenConnection[] }) {
  if (!broken.length) return null;
  return (
    <div className="border-b border-warning/30 bg-warning/10 px-6 py-2.5 text-sm">
      {broken.map((c) => (
        <div key={c.platform} className="flex items-center gap-2">
          <AlertTriangle size={14} className="text-warning" />
          <span>{PLATFORM_LABEL[c.platform]} needs to be reconnected, so your numbers may be out of date.</span>
          <Link
            className="font-medium text-accent underline"
            href={`/settings/connections?connect=${PLATFORM_SLUG[c.platform]}`}
          >
            Reconnect
          </Link>
        </div>
      ))}
    </div>
  );
}
