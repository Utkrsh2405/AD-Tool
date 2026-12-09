"use client";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { previewBulk, type AdListRow, type BulkOp } from "@/server/creative-manager/ads-model";
import { bulkEditAdsAction } from "@/server/creative-manager/ads-actions";

/** Pick a change, review exactly what will happen to each ad, then confirm. */
export function BulkEditDialog({ open, rows, onClose, onDone }: { open: boolean; rows: AdListRow[]; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<BulkOp["type"]>("status");
  const [status, setStatus] = useState<"ACTIVE" | "PAUSED">("PAUSED");
  const [prefix, setPrefix] = useState("");
  const [utm, setUtm] = useState({ source: "", medium: "", campaign: "", content: "" });
  const [busy, setBusy] = useState(false);

  const op: BulkOp = type === "status" ? { type, status } : type === "prefix" ? { type, prefix } : { type, ...utm };
  const preview = useMemo(() => previewBulk(rows, op), [rows, type, status, prefix, utm]); // eslint-disable-line react-hooks/exhaustive-deps
  const writable = rows.filter((r) => r.canWrite);
  const todo = preview.filter((p) => !p.skip && rows.find((r) => r.id === p.id)?.canWrite);
  const readOnly = rows.length - writable.length;
  const utmEmpty = type === "utm" && !Object.values(utm).some((v) => v.trim());

  const apply = async () => {
    setBusy(true);
    const { results } = await bulkEditAdsAction(todo.map((p) => p.id), op);
    setBusy(false);
    const ok = results.filter((r) => r.ok).length;
    const failed = results.filter((r) => !r.ok);
    if (ok) toast.success(`${ok} ad${ok === 1 ? "" : "s"} updated (demo data, logged in your activity history).`);
    if (failed.length) toast.error(`${failed.length} could not be updated. ${failed[0].error ?? ""}`);
    onDone();
  };

  return (
    <Dialog open={open} onClose={onClose} title={`Bulk edit ${rows.length} ad${rows.length === 1 ? "" : "s"}`} description="Choose a change, check the preview, then confirm. Nothing is saved until you confirm." className="max-w-2xl">
      <div className="space-y-3">
        <label className="block text-sm">What do you want to change?
          <Select value={type} onChange={(e) => setType(e.target.value as BulkOp["type"])} className="mt-1">
            <option value="status">Turn on or pause</option><option value="prefix">Add a name prefix</option><option value="utm">Add UTM tags to landing links</option>
          </Select>
        </label>
        {type === "status" && (
          <Select aria-label="New status" value={status} onChange={(e) => setStatus(e.target.value as "ACTIVE" | "PAUSED")}>
            <option value="PAUSED">Pause</option><option value="ACTIVE">Turn on</option>
          </Select>
        )}
        {type === "prefix" && <Input aria-label="Name prefix" placeholder="For example [Diwali]" value={prefix} maxLength={40} onChange={(e) => setPrefix(e.target.value)} />}
        {type === "utm" && (
          <div className="grid grid-cols-2 gap-2">
            {(["source", "medium", "campaign", "content"] as const).map((k) => (
              <Input key={k} aria-label={`UTM ${k}`} placeholder={`utm_${k}`} value={utm[k]} maxLength={80} onChange={(e) => setUtm((u) => ({ ...u, [k]: e.target.value }))} />
            ))}
          </div>
        )}
        <div className="max-h-56 overflow-auto rounded border border-border">
          <table className="w-full text-xs">
            <caption className="sr-only">Preview of changes</caption>
            <thead className="bg-surface2 text-left"><tr><th className="p-2">Ad</th><th className="p-2">Now</th><th className="p-2">After</th></tr></thead>
            <tbody>
              {preview.map((p) => (
                <tr key={p.id} className="border-t border-border align-top">
                  <td className="p-2">{p.name}</td>
                  <td className="max-w-[10rem] break-all p-2 text-muted">{p.before}</td>
                  <td className="max-w-[10rem] break-all p-2">{p.skip ? <span className="text-muted">Skipped: {p.skip}</span> : p.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {readOnly > 0 && <p className="text-xs text-warning">{readOnly} of these ads are on a live ad account. Bulk changes to live ads are not connected yet, so they will be left as they are.</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || todo.length === 0 || utmEmpty} onClick={() => void apply()}>{busy ? "Applying" : `Confirm change to ${todo.length} ad${todo.length === 1 ? "" : "s"}`}</Button>
        </div>
      </div>
    </Dialog>
  );
}
