import { toast } from "@/components/ui/toast";

/**
 * Run `commit` after a short grace period, showing a toast with an Undo button.
 * Returns nothing; if the user clicks Undo, `onUndo` runs and `commit` never does.
 */
export function deferWithUndo(message: string, commit: () => void, onUndo: () => void, ms = 5000) {
  let cancelled = false;
  toast.info(message, {
    duration: ms,
    action: { label: "Undo", onClick: () => { cancelled = true; onUndo(); } },
  });
  window.setTimeout(() => { if (!cancelled) commit(); }, ms + 150);
}
