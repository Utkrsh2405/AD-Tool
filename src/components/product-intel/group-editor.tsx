"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { validateTree, type RuleTree } from "@/lib/productsets";
import type { Suggestions } from "@/components/catalog/types";
import { RuleBuilder } from "@/components/catalog/rule-builder";
import { PreviewPanel } from "@/components/catalog/preview-panel";
import { defaultRule } from "@/components/catalog/rule-row";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { createGroup, deleteGroup, updateGroup } from "@/server/product-intel/actions";

export interface GroupInitial { id: string; name: string; description: string; tree: RuleTree }

/** Rule-based editor for an internal Product Group. Reuses the product set rule builder and live preview. */
export function GroupEditor({ initial, suggestions, canDelete }: { initial?: GroupInitial; suggestions: Suggestions; canDelete?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [tree, setTree] = useState<RuleTree>(initial?.tree ?? { op: "AND", rules: [defaultRule()] });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const valid = validateTree(tree);

  const save = () => start(async () => {
    setError(null);
    if (!name.trim()) { setError("Give your group a name first."); return; }
    if (!valid.ok) { setError(valid.error); return; }
    try {
      const payload = { name, description, ruleTree: tree };
      const r = initial ? await updateGroup(initial.id, payload) : await createGroup(payload);
      if (!r.ok) { setError(r.error); toast.error(r.error); return; }
      toast.success(initial ? "Group saved" : "Group created");
      if (!initial && "id" in r) router.push(`/product-intelligence/groups/${r.id}`);
      router.refresh();
    } catch {
      setError("Could not save this group. Please try again.");
      toast.error("Could not save this group. Please try again.");
    }
  });

  const remove = () => {
    if (!initial || !window.confirm("Delete this group? Your products and ads are not affected.")) return;
    start(async () => {
      try {
        const r = await deleteGroup(initial.id);
        if (!r.ok) { toast.error(r.error); return; }
        toast.success("Group deleted");
        router.push("/product-intelligence/groups");
        router.refresh();
      } catch { toast.error("Could not delete this group. Please try again."); }
    });
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <label className="block text-sm"><span className="mb-1 block text-muted">Group name</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Festive kurtas" /></label>
        <label className="block text-sm"><span className="mb-1 block text-muted">Note (optional)</span>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="What is this group for?" /></label>
      </Card>
      <RuleBuilder value={tree} onChange={setTree} suggestions={suggestions} />
      <PreviewPanel tree={tree} />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={save} disabled={pending}>{pending ? "Saving..." : initial ? "Save group" : "Create group"}</Button>
        {initial && canDelete && <Button variant="danger" onClick={remove} disabled={pending}>Delete group</Button>}
      </div>
    </div>
  );
}
