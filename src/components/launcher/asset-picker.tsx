"use client";
import { AssetThumb } from "@/components/creatives/asset-thumb";
import { listAssetsAction } from "@/components/creatives/actions";
import { aspectWarning, nearestRatio } from "@/components/creatives/aspect";
import { Uploader } from "@/components/creatives/uploader";
import { cn } from "@/lib/utils";
import { useWizard } from "./wizard-context";

export function AssetPicker({ selected, onToggle, imagesOnly }: { selected: string[]; onToggle: (id: string) => void; imagesOnly?: boolean }) {
  const { options, setOptions } = useWizard();
  const assets = options.assets.filter((a) => !imagesOnly || a.kind === "IMAGE");
  const reload = async () => setOptions({ ...options, assets: await listAssetsAction() });
  return (
    <div className="space-y-3">
      <Uploader compact onUploaded={() => void reload()} />
      {assets.length === 0 ? (
        <p className="text-sm text-muted">No files yet. Upload one above.</p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
          {assets.map((a) => {
            const on = selected.includes(a.id);
            const warn = aspectWarning(a.width, a.height, a.kind);
            return (
              <li key={a.id}>
                <button type="button" role="checkbox" aria-checked={on} onClick={() => onToggle(a.id)} title={warn ?? a.name}
                  className={cn("relative block w-full overflow-hidden rounded-lg border-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent", on ? "border-accent" : "border-transparent")}>
                  <AssetThumb kind={a.kind} url={a.url} name={a.name} className="aspect-square w-full" />
                  <span className="block truncate bg-card px-1.5 py-1 text-[11px]">{a.name}</span>
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">{nearestRatio(a.width, a.height) ?? "?"}{warn ? " !" : ""}</span>
                  {on && <span className="absolute right-1 top-1 rounded bg-accent px-1.5 text-[10px] text-accentFg">Selected</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
