"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, Plus } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Tabs } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

interface Option { label: string; blurb: string; href?: string }

const CAMPAIGN: Option[] = [
  { label: "New campaign", blurb: "Guided steps for Meta or Google. It always starts paused until you confirm.", href: "/campaigns/new" },
  { label: "Meta Ads studio", blurb: "Build a Facebook and Instagram campaign with full control.", href: "/meta-ads/campaign" },
  { label: "Google Ads studio", blurb: "Build a Search or Shopping campaign on Google.", href: "/google-ads" },
];

const AD_TYPES: Option[] = [
  { label: "Facebook Custom Ad", blurb: "You choose the image or video, text and audience yourself.", href: "/meta-ads/campaign" },
  { label: "Facebook Smart Ad", blurb: "Meta tries several versions of your ad and favours the best one." },
  { label: "Facebook Dynamic Ad", blurb: "Shows each shopper the products from your catalog they are most likely to buy.", href: "/meta-ads/campaign" },
  { label: "YouTube Ad", blurb: "Video ads that play before or next to YouTube videos." },
  { label: "Search Ad", blurb: "Text ads that appear when people search Google for what you sell.", href: "/google-ads/search" },
  { label: "Google Shopping Ad", blurb: "Product photo ads with price, straight from your catalog.", href: "/google-ads/shopping" },
];

const TABS = [{ id: "campaign", label: "Campaign" }, { id: "adset", label: "AdSet" }, { id: "ad", label: "Ad" }];
const typing = (t: EventTarget | null) => { const el = t as HTMLElement | null; return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)); };

/** Global "+" button (bottom-right) and the Create dialog. Shortcut: n. */
export function CreateFab() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("campaign");
  const pathname = usePathname();

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const options = tab === "campaign" ? CAMPAIGN : AD_TYPES;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Create new (shortcut: n)"
        title="Create new (n)"
        className="fixed bottom-5 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accentFg shadow-lg transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:right-6"
      >
        <Plus size={22} aria-hidden />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Create" description="Pick what you want to make. Nothing goes live until you confirm." className="max-w-lg">
        <Tabs label="What to create" items={TABS} value={tab} onChange={setTab} className="mt-4" />
        <ul className="mt-3 max-h-[55vh] space-y-2 overflow-y-auto" aria-label={`${tab} options`}>
          {options.map((o) => {
            const body = (
              <>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm font-medium">{o.label}{!o.href && <Badge tone="soon" className="px-1.5 py-0 text-[10px]">Soon</Badge>}</div>
                  <p className="mt-0.5 text-xs text-muted">{o.blurb}</p>
                </div>
                {o.href && <ArrowRight size={16} className="shrink-0 text-muted" aria-hidden />}
              </>
            );
            return (
              <li key={o.label}>
                {o.href ? (
                  <Link href={o.href} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-surface2">{body}</Link>
                ) : (
                  <div aria-disabled="true" className={cn("flex items-center gap-3 rounded-lg border border-dashed border-border p-3 opacity-70")}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">Tip: press <Kbd>n</Kbd> anywhere to open this.</p>
      </Dialog>
    </>
  );
}
