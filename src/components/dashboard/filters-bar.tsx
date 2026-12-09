"use client";
import { usePathname, useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { Check, ChevronDown, GitCompareArrows, SlidersHorizontal, X } from "lucide-react";
import type { SpendCategory } from "@prisma/client";
import type { Channel, CompareMode, DashboardFilters, PaymentFilter } from "@/lib/metrics/types";
import { serializeFilters } from "@/lib/metrics/registry";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { setUiMode } from "@/app/(app)/overview/actions";
import { DateRangePicker } from "./date-range-picker";
import { Popover } from "./popover";
import { CATEGORY_LABEL } from "./palette";

const COMPARE: { v: CompareMode; label: string }[] = [
  { v: "none", label: "No comparison" },
  { v: "dod", label: "Previous day" },
  { v: "wow", label: "Same weekday last week" },
  { v: "mom", label: "Last month" },
  { v: "yoy", label: "Last year" },
];
const CATS: SpendCategory[] = ["PERFORMANCE", "BRANDING", "RETENTION"];
const ALL_CATS: SpendCategory[] = ["PERFORMANCE", "BRANDING", "RETENTION", "UNCATEGORIZED"];
const CHANNELS: { v: Channel; label: string }[] = [{ v: "META", label: "Meta" }, { v: "GOOGLE", label: "Google" }];

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors", on ? "border-accent bg-accent/10 text-accent" : "border-border text-muted hover:text-fg")}>
      {on && <Check size={12} className="mr-1 inline" aria-hidden />}{children}
    </button>
  );
}

function Seg<T extends string>({ value, options, onChange, label, className }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; label: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex rounded-lg border border-border bg-surface2 p-0.5 text-xs", className)}>
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}
          className={cn("rounded-md px-2.5 py-1 font-medium transition-colors", value === o.v ? "bg-card text-fg shadow-sm" : "text-muted hover:text-fg")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

interface Props {
  filters: DashboardFilters;
  tz: string;
  today: string;
  compareText: string | null;
  uiMode: "SIMPLE" | "PRO";
  /** Streamed server content, e.g. the "Left out N orders" note. */
  children?: ReactNode;
}

export function FiltersBar({ filters, tz, today, compareText, uiMode, children }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();

  const push = (patch: Partial<DashboardFilters>) => {
    const qs = serializeFilters({ ...filters, ...patch });
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };
  const toggleChannel = (c: Channel) => {
    const next = filters.channels.includes(c) ? filters.channels.filter((x) => x !== c) : [...filters.channels, c];
    if (next.length) push({ channels: next });
    else toast.info("Keep at least one channel switched on.");
  };
  const allCats = filters.categories.length === 0 || filters.categories.length >= ALL_CATS.length;
  const catOn = (c: SpendCategory) => allCats || filters.categories.includes(c);
  const toggleCat = (c: SpendCategory) => {
    // The three chips are the whole choice: deselecting any chip drops uncategorised spend too.
    const cur = allCats ? CATS : filters.categories.filter((x) => CATS.includes(x));
    const next = cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c];
    if (next.length === 0) return toast.info("Keep at least one ad type switched on.");
    push({ categories: next.length === CATS.length ? ALL_CATS : next });
  };
  const changeMode = (v: "SIMPLE" | "PRO") =>
    start(async () => {
      const r = await setUiMode(v);
      if (r.ok) toast.success(v === "PRO" ? "Showing more numbers (Pro view)." : "Showing the essentials (Simple view).");
      else toast.error("Could not change the view. Please try again.");
      router.refresh();
    });

  // Active (non-default) filters become removable chips.
  const active: { id: string; text: string; clear: () => void }[] = [];
  if (filters.channels.length < CHANNELS.length) active.push({ id: "ch", text: `Only ${CHANNELS.filter((c) => filters.channels.includes(c.v)).map((c) => c.label).join(", ")}`, clear: () => push({ channels: CHANNELS.map((c) => c.v) }) });
  if (!allCats) active.push({ id: "cat", text: CATS.filter((c) => catOn(c)).map((c) => CATEGORY_LABEL[c]).join(" + "), clear: () => push({ categories: ALL_CATS }) });
  if (filters.payment !== "ALL") active.push({ id: "pay", text: filters.payment === "COD" ? "COD only" : "Prepaid only", clear: () => push({ payment: "ALL" }) });
  if (filters.gstView === "incl") active.push({ id: "gst", text: "Incl. GST", clear: () => push({ gstView: "excl" }) });
  if (!filters.excludeFlagged) active.push({ id: "flag", text: "Flagged orders included", clear: () => push({ excludeFlagged: true }) });
  const cmpLabel = COMPARE.find((c) => c.v === filters.compare)?.label ?? "No comparison";
  const reset = () => push({ channels: CHANNELS.map((c) => c.v), categories: ALL_CATS, payment: "ALL", gstView: "excl", excludeFlagged: true });

  return (
    <div className={cn("sticky top-14 z-20 -mx-4 border-b border-border bg-bg/90 px-4 py-2.5 backdrop-blur transition-opacity sm:-mx-6 sm:px-6", pending && "opacity-70")} aria-busy={pending}>
      <div className="flex flex-wrap items-center gap-2">
        <DateRangePicker from={filters.from} to={filters.to} tz={tz} today={today} onChange={(r) => push(r)} />

        <Popover label={`Compare with: ${cmpLabel}`} trigger={<><GitCompareArrows size={15} className="text-muted" aria-hidden /><span>{filters.compare === "none" ? "Compare" : `vs ${cmpLabel.toLowerCase()}`}</span><ChevronDown size={14} className="text-muted" aria-hidden /></>}>
          {(close) => (
            <div role="radiogroup" aria-label="Compare with" className="-m-1 space-y-0.5">
              {COMPARE.map((c) => (
                <button key={c.v} type="button" role="radio" aria-checked={filters.compare === c.v} onClick={() => { push({ compare: c.v }); close(); }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface2">
                  {c.label}{filters.compare === c.v && <Check size={14} className="text-accent" aria-hidden />}
                </button>
              ))}
              {compareText && filters.compare !== "none" && <p className="px-2.5 pt-1 text-xs text-muted">Comparing with {compareText}</p>}
            </div>
          )}
        </Popover>

        <Popover
          label={`Filters${active.length ? `, ${active.length} active` : ""}`}
          active={active.length > 0}
          panelClass="w-[min(24rem,calc(100vw-2rem))]"
          trigger={<><SlidersHorizontal size={15} className="text-muted" aria-hidden />Filters{active.length > 0 && <span className="rounded-full bg-accent px-1.5 text-[11px] leading-5 text-accentFg">{active.length}</span>}</>}
        >
          {() => (
            <div className="space-y-4">
              <fieldset>
                <legend className="mb-1.5 text-xs font-medium text-muted">Ad channels</legend>
                <div className="flex flex-wrap gap-1.5">{CHANNELS.map((c) => <Chip key={c.v} on={filters.channels.includes(c.v)} onClick={() => toggleChannel(c.v)}>{c.label}</Chip>)}</div>
              </fieldset>
              <fieldset>
                <legend className="mb-1.5 text-xs font-medium text-muted">Ad types</legend>
                <div className="flex flex-wrap gap-1.5">{CATS.map((c) => <Chip key={c} on={catOn(c)} onClick={() => toggleCat(c)}>{CATEGORY_LABEL[c]}</Chip>)}</div>
              </fieldset>
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted">Payment type</p>
                <Seg<PaymentFilter> label="Payment type" value={filters.payment} onChange={(v) => push({ payment: v })} options={[{ v: "ALL", label: "All orders" }, { v: "COD", label: "Cash on delivery" }, { v: "PREPAID", label: "Prepaid" }]} />
              </div>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span>Show amounts including GST</span>
                <Switch label="Show amounts including GST" checked={filters.gstView === "incl"} onChange={(v) => push({ gstView: v ? "incl" : "excl" })} />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>Leave out flagged orders</span>
                  <Switch label="Leave out flagged orders" checked={filters.excludeFlagged} onChange={(v) => push({ excludeFlagged: v })} />
                </div>
                {filters.excludeFlagged && <div className="min-h-4">{children}</div>}
              </div>
              {active.length > 0 && <button type="button" onClick={reset} className="text-xs font-medium text-accent hover:underline">Reset all filters</button>}
            </div>
          )}
        </Popover>

        <Seg<"SIMPLE" | "PRO"> className="ml-auto" label="Dashboard detail" value={uiMode} onChange={changeMode} options={[{ v: "SIMPLE", label: "Simple" }, { v: "PRO", label: "Pro" }]} />
      </div>
      {active.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Active filters">
          {active.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={a.clear} aria-label={`Remove filter: ${a.text}`} className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 py-0.5 pl-2.5 pr-1.5 text-xs font-medium text-accent hover:bg-accent/20">
                {a.text}<X size={12} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
