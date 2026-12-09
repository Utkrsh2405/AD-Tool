"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { addCustomDimension } from "@/server/ai-hooks/actions";
import { validateCustomDimension } from "@/lib/ai-hooks/dimensions";

export function CustomDimensionDialog({ open, onClose, isSample }: { open: boolean; onClose: () => void; isSample: boolean }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [desc, setDesc] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function save() {
    const bad = validateCustomDimension(label, desc);
    if (bad) return setErr(bad);
    setErr(null);
    start(async () => {
      const r = await addCustomDimension(label, desc);
      if (!r.ok) return setErr(r.error);
      toast.success(isSample ? "Dimension added. In sample mode its values are made up." : "Dimension added. Run tagging to fill it in for your creatives.");
      setLabel(""); setDesc("");
      onClose();
      router.refresh();
    });
  }

  return (
    <Dialog open={open} onClose={onClose} title="Describe your own dimension" description="Tell the AI what to look for in each creative, in plain words. For example: Is a dog shown?">
      <div className="space-y-3">
        <div>
          <label htmlFor="cd-label" className="mb-1 block text-sm font-medium">Name</label>
          <Input id="cd-label" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder="Pet in the picture" />
        </div>
        <div>
          <label htmlFor="cd-desc" className="mb-1 block text-sm font-medium">What should the AI look for?</label>
          <textarea
            id="cd-desc" value={desc} maxLength={300} rows={3} onChange={(e) => setDesc(e.target.value)}
            placeholder="Which pet, if any, is shown with the product: dog, cat, other or none."
            className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/25"
          />
        </div>
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="button" onClick={save} disabled={busy}>{busy ? "Adding..." : "Add dimension"}</Button>
        </div>
      </div>
    </Dialog>
  );
}
