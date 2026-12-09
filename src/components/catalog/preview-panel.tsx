"use client";
import { useEffect, useState } from "react";
import { describeTree, validateTree, type RuleTree } from "@/lib/productsets";
import { previewTree } from "@/server/productsets/actions";
import { formatInr } from "@/lib/format";
import { Card } from "@/components/ui/card";
import type { PreviewResult } from "./types";

export function PreviewPanel({ tree }: { tree: RuleTree }) {
  const [res, setRes] = useState<PreviewResult | null>(null);
  const [loading, setLoading] = useState(false);
  const v = validateTree(tree);
  const key = JSON.stringify(tree);

  useEffect(() => {
    const check = validateTree(JSON.parse(key));
    if (!check.ok) { setRes({ ok: false, error: check.error }); return; }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(() => {
      previewTree(check.tree)
        .then((r) => { if (!cancelled) setRes(r); })
        .catch(() => { if (!cancelled) setRes({ ok: false, error: "Could not load the preview. Please try again." }); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [key]);

  return (
    <Card className="space-y-3" aria-live="polite">
      <p className="text-sm text-muted">{v.ok ? describeTree(v.tree) : "Finish the rules to see a preview."}</p>
      {res && !res.ok && <p className="text-sm text-warning">{res.error}</p>}
      {res?.ok && (
        <>
          <p className={loading ? "text-lg font-semibold opacity-60" : "text-lg font-semibold"}>
            Matches {res.count} of {res.total} products
          </p>
          {res.sample.length > 0 ? (
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {res.sample.map((p) => (
                <li key={p.id} title={`${p.title} · ${formatInr(p.price)} · ${Math.round(p.inStockPct)}% in stock`}>
                  {p.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.imageUrl} alt={p.title} loading="lazy" className="aspect-square w-full rounded-lg border border-border object-cover" />
                  ) : (
                    <div className="flex aspect-square items-center justify-center rounded-lg border border-border bg-surface2 px-1 text-center text-[10px] text-muted">{p.title.slice(0, 18)}</div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No products match yet. Try loosening a rule.</p>
          )}
        </>
      )}
      {!res && loading && <p className="text-sm text-muted">Checking your products…</p>}
    </Card>
  );
}
