"use server";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { isObj, loadImageConfig } from "./load";
import { mutateOrgConfig } from "@/server/org-settings";
import { imageConfigSchema, type ImageConfig } from "@/lib/catalog-manager/overrides/image-config";

export async function saveImageConfig(input: unknown): Promise<{ ok: true; config: ImageConfig } | { ok: false; error: string }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "You do not have permission to change this." };
  const p = imageConfigSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Width and height must be between 100 and 4000 pixels." };
  const before = await loadImageConfig(ctx.orgId);
  await mutateOrgConfig(ctx.orgId, (raw) => {
    const cat = isObj(raw.catalog) ? raw.catalog : {};
    return { config: { ...raw, catalog: { ...cat, image: p.data } }, result: null };
  });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "catalog.image_config.update", entity: "OrgSettings", before: before as unknown as Prisma.InputJsonValue, after: p.data as unknown as Prisma.InputJsonValue });
  revalidatePath("/catalog-manager/configuration");
  return { ok: true, config: p.data };
}
