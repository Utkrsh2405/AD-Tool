"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "@/components/ui/toast";
import { formatNumberIndian } from "@/lib/format";
import { createAssetGroupAction, setGroupEnabledAction } from "@/server/catalog-manager/titles/actions";
import type { GroupRow } from "@/server/catalog-manager/titles/groups";

export function GroupsTable({ groups, canEdit }: { groups: GroupRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, start] = useTransition();
  const [form, setForm] = useState({ name: "", vendor: "", productType: "", tag: "", google: true, meta: true });

  function toggle(g: GroupRow, v: boolean) {
    start(async () => {
      const r = await setGroupEnabledAction(g.id, v);
      if (!r.ok) return void toast.error(r.error);
      toast.success(v ? `${g.name} is on.` : `${g.name} is off.`);
      router.refresh();
    });
  }
  function create() {
    const platforms = [form.google && "GOOGLE", form.meta && "META"].filter(Boolean) as string[];
    start(async () => {
      const r = await createAssetGroupAction({ name: form.name, platforms: platforms as ("GOOGLE" | "META")[], vendor: form.vendor || undefined, productType: form.productType || undefined, tag: form.tag || undefined });
      if (!r.ok) return void toast.error(r.error);
      toast.success("Asset group created.");
      setOpen(false);
      setForm({ name: "", vendor: "", productType: "", tag: "", google: true, meta: true });
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="groups-h" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="groups-h" className="text-base font-semibold">Asset groups</h2>
        <Button variant="secondary" onClick={() => setOpen(true)} disabled={!canEdit}><Plus size={16} aria-hidden /> New group</Button>
      </div>
      {groups.length === 0 ? (
        <EmptyState title="No asset groups yet" description="An asset group picks the products whose titles you want to improve, for example one brand or one product type. You can also generate titles for all active products without a group." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">Asset groups for AI titles</caption>
            <thead className="border-b border-border text-xs text-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Group</th>
                <th scope="col" className="px-4 py-2 font-medium">Platforms</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">Products</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">Live AI titles</th>
                <th scope="col" className="px-4 py-2 font-medium">On / off</th>
                <th scope="col" className="px-4 py-2 font-medium"><span className="sr-only">Analysis</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {groups.map((g) => (
                <tr key={g.id}>
                  <th scope="row" className="px-4 py-3 font-medium">
                    {g.name}
                    {!g.ruleOk && <Badge tone="danger" className="ml-2">Rules need fixing</Badge>}
                  </th>
                  <td className="px-4 py-3">{g.platforms.map((p) => (p === "GOOGLE" ? "Google" : "Meta")).join(", ") || "None"}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatNumberIndian(g.productCount)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatNumberIndian(g.publishedCount)}</td>
                  <td className="px-4 py-3"><Switch checked={g.isEnabled} onChange={(v) => toggle(g, v)} label={`${g.name} on or off`} disabled={!canEdit || busy} /></td>
                  <td className="px-4 py-3"><Link className="text-accent underline" href={`/catalog-manager/titles/analysis?group=${g.id}`}>View analysis<span className="sr-only"> for {g.name}</span></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="New asset group" description="Pick which products belong to this group. Leave a filter empty to ignore it.">
        <div className="space-y-3 text-sm">
          <label className="block"><span className="mb-1 block font-medium">Group name</span><Input value={form.name} maxLength={80} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="block"><span className="mb-1 block font-medium">Brand is exactly</span><Input value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })} /></label>
          <label className="block"><span className="mb-1 block font-medium">Product type is exactly</span><Input value={form.productType} onChange={(e) => setForm({ ...form, productType: e.target.value })} /></label>
          <label className="block"><span className="mb-1 block font-medium">Has the tag</span><Input value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} /></label>
          <fieldset className="flex gap-4">
            <legend className="sr-only">Platforms</legend>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.google} onChange={(e) => setForm({ ...form, google: e.target.checked })} /> Google</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={form.meta} onChange={(e) => setForm({ ...form, meta: e.target.checked })} /> Meta</label>
          </fieldset>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={create} disabled={busy || form.name.trim().length < 2 || (!form.google && !form.meta)}>Create group</Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}
