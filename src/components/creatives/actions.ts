"use server";
import { db } from "@/server/db";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import type { AssetView } from "@/components/launcher/state";

export async function listAssetsAction(): Promise<AssetView[]> {
  const ctx = await requireOrgContext();
  const rows = await db.creativeAsset.findMany({ where: { orgId: ctx.orgId }, orderBy: { createdAt: "desc" }, take: 300 });
  return rows.map((r) => ({ id: r.id, kind: r.kind as "IMAGE" | "VIDEO", name: r.name, url: r.url, width: r.width, height: r.height }));
}

export async function renameAssetAction(id: string, name: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You don't have permission to rename files." };
  const clean = name.trim().slice(0, 120);
  if (!clean) return { ok: false, error: "Give the file a name." };
  const r = await db.creativeAsset.updateMany({ where: { id, orgId: ctx.orgId }, data: { name: clean } });
  return r.count ? { ok: true } : { ok: false, error: "We couldn't find that file." };
}
