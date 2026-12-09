import Link from "next/link";
import { PRESETS, presetRange, formatRange, type PresetKey } from "@/components/dashboard/presets";
import { cn } from "@/lib/utils";

/** Simple date presets that write the shared from/to/preset URL params. */
export function RangeLinks({ base, tz, from, to, preset }: { base: string; tz: string; from: string; to: string; preset?: string }) {
  const keys: PresetKey[] = ["7d", "30d", "mtd", "last_month"];
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Date range">
      {PRESETS.filter((p) => keys.includes(p.key)).map((p) => {
        const r = presetRange(p.key, tz);
        const on = preset === p.key;
        return (
          <Link key={p.key} href={`${base}?from=${r.from}&to=${r.to}&preset=${p.key}`} aria-current={on ? "true" : undefined}
            className={cn("rounded-full border px-3 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring", on ? "border-accent bg-accent/10 text-accent" : "border-border text-muted hover:text-fg")}>
            {p.label}
          </Link>
        );
      })}
      <span className="text-xs text-muted">{formatRange({ from, to })}</span>
    </div>
  );
}
