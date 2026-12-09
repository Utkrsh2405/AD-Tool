"use client";
import { useRef, useState } from "react";
import { UploadCloud } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { ACCEPT, validateFile } from "./aspect";

interface Item { name: string; pct: number; error?: string; done?: boolean }

function send(file: File, onPct: (p: number) => void): Promise<string | null> {
  return new Promise((resolve) => {
    const fd = new FormData();
    fd.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/assets");
    xhr.upload.onprogress = (e) => e.lengthComputable && onPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        // The API answers 200 with per-file results; a rejected file comes back as ok:false.
        try {
          const j = JSON.parse(xhr.responseText) as { results?: { ok: boolean; error?: string }[] };
          const bad = j.results?.find((r) => !r.ok);
          if (bad) return resolve(bad.error || "That file could not be uploaded.");
        } catch { /* not JSON: treat as success */ }
        return resolve(null);
      }
      let msg = "Upload failed. Please try again.";
      if (xhr.status === 403) msg = "You don't have permission to upload.";
      if (xhr.status === 413) msg = "That file is too large.";
      try {
        const j = JSON.parse(xhr.responseText) as { error?: string };
        if (j.error && xhr.status < 500) msg = j.error;
      } catch { /* keep friendly default */ }
      resolve(msg);
    };
    xhr.onerror = () => resolve("Network problem. Check your connection and try again.");
    xhr.send(fd);
  });
}

export function Uploader({ onUploaded, compact }: { onUploaded: () => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);

  const upload = async (files: File[]) => {
    const start = items.length;
    setItems((cur) => [...cur, ...files.map((f) => ({ name: f.name, pct: 0 }))]);
    const results: string[] = [];
    for (const [i, f] of files.entries()) {
      const idx = start + i;
      const patch = (p: Partial<Item>) => setItems((cur) => cur.map((x, j) => (j === idx ? { ...x, ...p } : x)));
      const bad = validateFile(f);
      if (bad) { patch({ error: bad }); results.push(bad); continue; }
      const err = await send(f, (pct) => patch({ pct }));
      patch(err ? { error: err } : { pct: 100, done: true });
      results.push(err ?? "ok");
    }
    const bad = (n: number) => `${n} file${n > 1 ? "s" : ""}`;
    const okCount = results.filter((r) => r === "ok").length;
    if (okCount) toast.success(`${bad(okCount)} uploaded.`);
    const failed = results.filter((r) => r !== "ok");
    if (failed.length) toast.error(`${bad(failed.length)} could not be uploaded. ${failed[0]}`);
    if (okCount) onUploaded();
  };

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void upload(Array.from(e.dataTransfer.files)); }}
        className={cn("flex flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition-colors duration-150", compact ? "p-4" : "p-10", over ? "border-accent bg-accent/10" : "border-border hover:border-muted")}
      >
        <UploadCloud size={26} className={cn("mb-2", over ? "text-accent" : "text-muted")} />
        <p className="text-sm font-medium">{over ? "Drop to upload" : "Drag images or videos here"}</p>
        <p className="text-xs text-muted">JPG, PNG, WebP, MP4, MOV. Images up to 30 MB, videos up to 200 MB.</p>
        <button type="button" className="mt-2 text-sm text-accent hover:underline" onClick={() => input.current?.click()}>Or choose files</button>
        <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" aria-label="Choose files to upload"
          onChange={(e) => { void upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>
      {items.length > 0 && (
        <ul className="space-y-1 text-xs" aria-live="polite">
          {items.map((it, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{it.name}</span>
              {it.error ? <span className="text-danger">{it.error}</span> : it.done ? <span className="text-success">Uploaded</span> : (
                <span className="h-1.5 w-24 overflow-hidden rounded bg-border" role="progressbar" aria-valuenow={it.pct} aria-valuemin={0} aria-valuemax={100}>
                  <span className="block h-full bg-accent" style={{ width: `${it.pct}%` }} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
