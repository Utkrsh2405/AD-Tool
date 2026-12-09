/** Small "i" with a hover/focus popover. Pure CSS, keyboard reachable. */
export function InfoTip({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex">
      <button type="button" aria-label={text} className="flex h-4 w-4 items-center justify-center rounded-full border border-border text-[10px] leading-none text-muted hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        i
      </button>
      <span role="tooltip" className="pointer-events-none absolute left-1/2 top-full z-20 mt-1 hidden w-52 -translate-x-1/2 rounded-lg border border-border bg-card p-2 text-xs font-normal normal-case text-fg shadow-lg group-hover:block group-focus-within:block">
        {text}
      </span>
    </span>
  );
}
