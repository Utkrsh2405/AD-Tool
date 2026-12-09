"use server";

import { hasRole } from "../rbac";
import { requireOrgContext } from "../session";
import * as assets from "./assets";
import type { AssetView } from "./assets";

/** Server actions for the asset hub UI. Uploads go through POST /api/assets (multipart). */
export async function listCreativeAssets(): Promise<AssetView[]> {
  const ctx = await requireOrgContext();
  return assets.listAssets(ctx.orgId);
}

export async function renameCreativeAsset(id: string, name: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to rename files." };
  const ok = await assets.renameAsset(ctx.orgId, ctx.userId, id, name);
  return ok ? { ok } : { ok, error: "Could not rename that file." };
}

export async function deleteCreativeAsset(id: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "ADMIN")) return { ok: false, error: "Only admins can delete files." };
  const r = await assets.deleteAsset(ctx.orgId, ctx.userId, id);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}
