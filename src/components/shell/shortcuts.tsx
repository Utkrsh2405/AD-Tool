"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { ALL_NAV } from "./nav";

function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/** Global keyboard shortcuts: "g" then a letter navigates; "?" opens the cheat sheet. */
export function Shortcuts({ onPalette }: { onPalette: () => void }) {
  const router = useRouter();
  const [help, setHelp] = useState(false);
  const pending = useRef<number | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); onPalette(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector("dialog[open]")) return;
      if (pending.current) {
        window.clearTimeout(pending.current);
        pending.current = null;
        const hit = ALL_NAV.find((n) => n.keys === e.key.toLowerCase());
        if (hit) { e.preventDefault(); router.push(hit.href); }
        return;
      }
      if (e.key === "g") { pending.current = window.setTimeout(() => { pending.current = null; }, 1200); return; }
      if (e.key === "?") { e.preventDefault(); setHelp(true); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, onPalette]);

  return (
    <Dialog open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts" description="Move around without touching the mouse.">
      <ul className="space-y-2 text-sm">
        <li className="flex items-center justify-between"><span>Search and jump anywhere</span><span className="flex gap-1"><Kbd>Ctrl</Kbd><Kbd>K</Kbd></span></li>
        <li className="flex items-center justify-between"><span>Create a campaign, ad set or ad</span><Kbd>n</Kbd></li>
        <li className="flex items-center justify-between"><span>Show this help</span><Kbd>?</Kbd></li>
        {ALL_NAV.filter((n) => n.keys).map((n) => (
          <li key={n.href} className="flex items-center justify-between">
            <span>Go to {n.label}</span>
            <span className="flex gap-1"><Kbd>g</Kbd><Kbd>{n.keys}</Kbd></span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
