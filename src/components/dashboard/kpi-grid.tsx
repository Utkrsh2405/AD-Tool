"use client";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { KpiCard, type KpiItem } from "./kpi-card";
import { CustomizeDrawer } from "./customize-drawer";

interface Props {
  items: KpiItem[];
  /** Keys to show, in order (already resolved for Simple/Pro/saved layout). */
  initialKeys: string[];
  defaultKeys: string[];
  indian: boolean;
  hasCompare: boolean;
  canEdit: boolean;
}

export function KpiGrid({ items, initialKeys, defaultKeys, indian, hasCompare, canEdit }: Props) {
  const [keys, setKeys] = useState(initialKeys);
  const [seen, setSeen] = useState(initialKeys.join("|"));
  const [open, setOpen] = useState(false);
  // Re-sync when the server resolves a different layout (mode switch, reset).
  if (seen !== initialKeys.join("|")) {
    setSeen(initialKeys.join("|"));
    setKeys(initialKeys);
  }
  const byKey = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const visible = keys.map((k) => byKey.get(k)).filter((i): i is KpiItem => !!i);

  return (
    <section aria-label="Key numbers" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium">Key numbers</h2>
        <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => setOpen(true)}>
          Customize
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((it) => (
          <KpiCard key={it.key} item={it} indian={indian} hasCompare={hasCompare} />
        ))}
      </div>
      {open && (
        <CustomizeDrawer
          items={items}
          keys={keys}
          defaultKeys={defaultKeys}
          canEdit={canEdit}
          onClose={() => setOpen(false)}
          onApply={(k) => setKeys(k)}
        />
      )}
    </section>
  );
}
