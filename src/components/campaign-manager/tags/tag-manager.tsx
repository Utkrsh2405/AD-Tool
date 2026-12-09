"use client";
import { useMemo, useState } from "react";
import { Trash2, Pencil, Tag as TagIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DataTable } from "@/components/data/data-table";
import type { DataColumn } from "@/components/data/types";
import { useRun } from "@/components/settings/use-run";
import { TAG_COLOURS, autoTagPreview } from "@/lib/campaign-manager/tags";
import {
  assignTagAction, createTagAction, deleteTagAction, updateTagAction,
  previewAutoTagAction, applyAutoTagAction, removeAutoTagRuleAction,
} from "@/server/campaign-manager/tags/actions";

export interface TagRow { id: string; name: string; color: string; kind: "OWNERSHIP" | "CUSTOM"; count: number }
export interface TagCampaign { id: string; name: string; platform: string; status: string; tagIds: string[] }
interface Rule { id: string; tagId: string; nameContains: string }

function Dot({ color }: { color: string }) {
  return <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-border" style={{ backgroundColor: color }} />;
}

export function TagManager({ tags, campaigns, rules, canEdit, canDelete }: { tags: TagRow[]; campaigns: TagCampaign[]; rules: Rule[]; canEdit: boolean; canDelete: boolean }) {
  const { pending, run } = useRun();
  const [editing, setEditing] = useState<TagRow | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(TAG_COLOURS[0]);
  const [kind, setKind] = useState<"OWNERSHIP" | "CUSTOM">("CUSTOM");
  const [delTag, setDelTag] = useState<TagRow | null>(null);
  const [filterTag, setFilterTag] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [assignId, setAssignId] = useState("");
  const [ruleTag, setRuleTag] = useState("");
  const [needle, setNeedle] = useState("");
  const [preview, setPreview] = useState<{ id: string; name: string }[] | null>(null);
  const tagById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const reset = () => { setEditing(null); setName(""); setColor(TAG_COLOURS[0]); setKind("CUSTOM"); };
  const submit = () => run(() => (editing ? updateTagAction(editing.id, { name, color, kind }) : createTagAction({ name, color, kind })), reset);

  const shown = filterTag ? campaigns.filter((c) => c.tagIds.includes(filterTag)) : campaigns;
  const localPreview = ruleTag && needle.trim() ? autoTagPreview({ tagId: ruleTag, nameContains: needle }, campaigns) : [];

  const cols: DataColumn<TagCampaign>[] = [
    { id: "name", header: "Campaign", accessor: (r) => r.name, sortable: true },
    { id: "platform", header: "Channel", accessor: (r) => (r.platform === "META" ? "Meta" : r.platform === "GOOGLE" ? "Google" : r.platform), format: "badge" },
    { id: "status", header: "Status", accessor: (r) => r.status.charAt(0) + r.status.slice(1).toLowerCase().replace("_", " "), format: "badge", badgeTone: (v) => (v === "Active" ? "success" : "neutral") },
    {
      id: "tags", header: "Tags", accessor: (r) => r.tagIds.map((t) => tagById.get(t)?.name ?? "").join(", "),
      render: (r) => r.tagIds.length
        ? <span className="flex flex-wrap gap-1">{r.tagIds.map((id) => { const t = tagById.get(id); return t ? <Badge key={id}><Dot color={t.color} />&nbsp;{t.name}</Badge> : null; })}</span>
        : <span className="text-muted">No tags</span>,
    },
  ];

  const assign = (mode: "add" | "remove") =>
    run(() => assignTagAction(assignId, [...sel], mode), () => setSel(new Set()));

  return (
    <div className="space-y-8">
      <section aria-labelledby="tags-h" className="space-y-3">
        <h2 id="tags-h" className="text-base font-semibold">Your tags</h2>
        {canEdit && (
          <Card className="space-y-3 p-4">
            <p className="text-sm font-medium">{editing ? `Edit "${editing.name}"` : "Create a tag"}</p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex min-w-[10rem] flex-1 flex-col gap-1 text-sm">Name
                <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahul, Diwali 2026" />
              </label>
              <label className="flex flex-col gap-1 text-sm">Type
                <Select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Tag type">
                  <option value="CUSTOM">Custom label</option>
                  <option value="OWNERSHIP">Owner (who runs it)</option>
                </Select>
              </label>
              <fieldset className="flex flex-col gap-1 text-sm">
                <legend className="mb-1">Colour</legend>
                <div className="flex gap-1.5" role="radiogroup" aria-label="Tag colour">
                  {TAG_COLOURS.map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={`Colour ${c}`} onClick={() => setColor(c)}
                      className={`h-7 w-7 rounded-full border-2 ${color === c ? "border-fg" : "border-border"} focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring`} style={{ backgroundColor: c }} />
                  ))}
                </div>
              </fieldset>
              <Button onClick={submit} disabled={pending || !name.trim()}>{editing ? "Save changes" : "Create tag"}</Button>
              {editing && <Button variant="secondary" onClick={reset}>Cancel</Button>}
            </div>
          </Card>
        )}
        {tags.length === 0 ? (
          <EmptyState icon={TagIcon} title="No tags yet" description="Create your first tag above, then add it to campaigns below." />
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {tags.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate text-sm font-medium"><Dot color={t.color} />{t.name}</p>
                  <p className="text-xs text-muted">{t.kind === "OWNERSHIP" ? "Owner" : "Custom"} · {t.count} campaign{t.count === 1 ? "" : "s"}</p>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" aria-label={`Edit tag ${t.name}`} onClick={() => { setEditing(t); setName(t.name); setColor(t.color); setKind(t.kind); }}><Pencil className="h-4 w-4" /></Button>
                    {canDelete && <Button variant="ghost" aria-label={`Delete tag ${t.name}`} onClick={() => setDelTag(t)}><Trash2 className="h-4 w-4" /></Button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="assign-h" className="space-y-3">
        <h2 id="assign-h" className="text-base font-semibold">Tag campaigns</h2>
        <p className="text-sm text-muted">Tick campaigns, pick a tag and press Add. Use the filter to see only campaigns with one tag.</p>
        <DataTable
          id="cm-tags-campaigns" caption="Campaigns and their tags" columns={cols} rows={shown} rowKey={(r) => r.id}
          searchable searchPlaceholder="Search campaigns" selectable selectedKeys={sel} onSelectionChange={setSel}
          emptyTitle={campaigns.length ? "No campaigns with this tag" : "No campaigns yet"}
          emptyDescription={campaigns.length ? "Clear the tag filter to see everything." : "Connect an ad account and your campaigns will show up here."}
          toolbarExtra={
            <Select value={filterTag} onChange={(e) => setFilterTag(e.target.value)} aria-label="Show only campaigns with tag">
              <option value="">All campaigns</option>
              {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          }
        />
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Apply a tag to selected campaigns">
            <span className="text-sm text-muted" aria-live="polite">{sel.size} selected</span>
            <Select value={assignId} onChange={(e) => setAssignId(e.target.value)} aria-label="Tag to apply">
              <option value="">Choose a tag</option>
              {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
            <Button disabled={pending || !sel.size || !assignId} onClick={() => assign("add")}>Add tag</Button>
            <Button variant="secondary" disabled={pending || !sel.size || !assignId} onClick={() => assign("remove")}>Remove tag</Button>
          </div>
        )}
      </section>

      {canEdit && tags.length > 0 && (
        <section aria-labelledby="auto-h" className="space-y-3">
          <h2 id="auto-h" className="text-base font-semibold">Auto-tag by campaign name</h2>
          <p className="text-sm text-muted">Example: every campaign with &quot;diwali&quot; in its name gets the tag &quot;Festive&quot;. Preview first, then apply.</p>
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm">Tag
                <Select value={ruleTag} onChange={(e) => { setRuleTag(e.target.value); setPreview(null); }}>
                  <option value="">Choose a tag</option>
                  {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select>
              </label>
              <label className="flex min-w-[10rem] flex-1 flex-col gap-1 text-sm">Name contains
                <Input value={needle} maxLength={80} onChange={(e) => { setNeedle(e.target.value); setPreview(null); }} placeholder="e.g. diwali" />
              </label>
              <Button variant="secondary" disabled={pending || !ruleTag || !needle.trim()}
                onClick={() => run(async () => { const r = await previewAutoTagAction(ruleTag, needle); if (r.ok) setPreview(r.matches); else setPreview(null); return r; })}>
                Preview
              </Button>
            </div>
            {preview && (
              <div className="rounded-md border border-border bg-surface2 p-3 text-sm" aria-live="polite">
                <p className="font-medium">{preview.length} campaign{preview.length === 1 ? "" : "s"} would be tagged{localPreview.length > preview.length ? " (showing the first 200)" : ""}.</p>
                {preview.length > 0 && <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-auto pl-5 text-muted">{preview.slice(0, 20).map((m) => <li key={m.id}>{m.name}</li>)}{preview.length > 20 && <li>and {preview.length - 20} more</li>}</ul>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button disabled={pending || !preview.length} onClick={() => run(() => applyAutoTagAction(ruleTag, needle, false), () => setPreview(null))}>Apply once</Button>
                  <Button variant="secondary" disabled={pending} onClick={() => run(() => applyAutoTagAction(ruleTag, needle, true), () => setPreview(null))}>Apply and save rule</Button>
                </div>
              </div>
            )}
          </Card>
          {rules.length > 0 && (
            <ul className="space-y-1.5">
              {rules.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm">
                  <span>Names containing <strong>{r.nameContains}</strong> get <Badge>{tagById.get(r.tagId)?.name ?? "deleted tag"}</Badge></span>
                  <Button variant="ghost" aria-label={`Remove rule for ${r.nameContains}`} onClick={() => run(() => removeAutoTagRuleAction(r.id))}><Trash2 className="h-4 w-4" /></Button>
                </li>
              ))}
              <li className="text-xs text-muted">Saved rules are re-applied whenever you press Apply. They do not run by themselves yet.</li>
            </ul>
          )}
        </section>
      )}

      <ConfirmDialog
        open={!!delTag} onClose={() => setDelTag(null)} danger confirmLabel="Delete tag" busy={pending}
        title={`Delete "${delTag?.name ?? ""}"?`}
        description={`It will be removed from ${delTag?.count ?? 0} campaign${delTag?.count === 1 ? "" : "s"}. The campaigns themselves are not touched.`}
        onConfirm={() => { const id = delTag?.id; setDelTag(null); if (id) { if (filterTag === id) setFilterTag(""); run(() => deleteTagAction(id)); } }}
      />
    </div>
  );
}
