import Link from "next/link";
import { Compass } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent"><Compass size={22} /></span>
      <h1 className="text-2xl font-semibold tracking-tight">We can&apos;t find that page</h1>
      <p className="max-w-sm text-sm text-muted">The link may be old or mistyped. Head back to your overview.</p>
      <Link href="/overview" className={buttonClass("primary", "mt-2")}>Go to overview</Link>
    </main>
  );
}
