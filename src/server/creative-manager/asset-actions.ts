"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { getObjectBuffer, keyFromUrl, putObject } from "@/server/storage";
import { detectMedia } from "@/server/creatives/dimensions";

/** Copies the stored file and its row (non-destructive). Name becomes "<name> (copy)". */
export async function duplicateAssetAction(id: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You need Marketer access to copy files." };
  const row = await db.creativeAsset.findFirst({ where: { id, orgId: ctx.orgId } });
  if (!row) return { ok: false, error: "That file was not found." };
  const key = keyFromUrl(row.url);
  const bytes = key ? await getObjectBuffer(key) : null;
  if (!bytes) return { ok: false, error: "We could not read the original file, so nothing was copied." };
  const d = detectMedia(bytes);
  if (!d) return { ok: false, error: "This file type could not be copied." };
  const newKey = `${ctx.orgId}/${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.${d.ext}`;
  const { url } = await putObject(newKey, bytes, d.mime);
  const copy = await db.creativeAsset.create({
    data: { orgId: ctx.orgId, kind: row.kind, name: `${row.name} (copy)`.slice(0, 90), url, width: row.width, height: row.height, durationSec: row.durationSec, sizeBytes: row.sizeBytes },
  });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "asset.duplicate", entity: "CreativeAsset", entityId: copy.id, after: { from: id, name: copy.name } });
  revalidatePath("/creative-manager/assets");
  return { ok: true };
}
