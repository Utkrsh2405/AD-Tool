"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "@/components/ui/toast";

const ERRORS: Record<string, string> = {
  invalid_shop: "That store name does not look right. Use just the first part, like yourstore.",
  access_denied: "Connection was cancelled. You can try again whenever you are ready.",
  admin_only: "Only an admin can connect accounts. Ask your admin to do this step.",
  not_configured: "One-click connect is not set up yet. Use an access token instead, or open the setup guide.",
  state_expired: "That took too long and the link expired. Please start the connection again.",
};

/** Turns ?error= / ?connected= into a toast once, then cleans the URL. */
export function Flash() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const done = useRef(false);
  useEffect(() => {
    const error = sp.get("error");
    const connected = sp.get("connected");
    if ((!error && !connected) || done.current) return;
    done.current = true;
    if (error) toast.error(ERRORS[error] ?? "We could not finish connecting. Please try again.");
    else toast.success("Connected. Your data will start syncing shortly.");
    const next = new URLSearchParams(sp.toString());
    next.delete("error");
    next.delete("connected");
    const q = next.toString();
    router.replace(q ? `${path}?${q}` : path, { scroll: false });
  }, [sp, router, path]);
  return null;
}
