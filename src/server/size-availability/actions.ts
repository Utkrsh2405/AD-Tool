"use server";
import { revalidatePath } from "next/cache";
import { requireOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { parseCoreSizes } from "@/lib/size-availability/sizes";
import { saveCoreSizes } from "./query";

export async function saveCoreSizesAction(input: string): Promise<{ ok: boolean; error?: string; sizes?: string[] }> {
  const ctx = await requireOrgContext();
  if (!hasRole(ctx.role, "MARKETER")) return { ok: false, error: "Only marketers and admins can change core sizes." };
  if (input.length > 200) return { ok: false, error: "That list is too long." };
  const sizes = parseCoreSizes(input);
  try {
    await saveCoreSizes(ctx.orgId, sizes);
    revalidatePath("/product-intelligence/sizes");
    return { ok: true, sizes };
  } catch (e) {
    console.error("[sizes] save failed", e instanceof Error ? e.message : e);
    return { ok: false, error: "Could not save. Please try again." };
  }
}
