"use server";

import { MembershipRole, Platform, ProductSetStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspaceRole } from "@/lib/authorization";
import { PRODUCT_SET_CONDITIONS, PRODUCT_SET_GROUPS, productRuleTreeSchema } from "@/lib/product-sets/rules";
import { destinationSettingsSchema, evaluateProductSet, publishProductSet } from "@/lib/product-sets/service";
import { prisma } from "@/lib/prisma";
import { formWorkspaceId, noticeRedirect } from "@/lib/workspace-context";

const PATH = "/product-sets";

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function parseRuleTree(formData: FormData) {
  const groups = Array.from({ length: PRODUCT_SET_GROUPS }, (_, groupIndex) => ({
    combinator: text(formData, `group${groupIndex}Combinator`) || "AND",
    conditions: Array.from({ length: PRODUCT_SET_CONDITIONS }, (_, conditionIndex) => {
      const prefix = `g${groupIndex}c${conditionIndex}`;
      return { field: text(formData, `${prefix}Field`), operator: text(formData, `${prefix}Operator`), value: text(formData, `${prefix}Value`) };
    }).filter((condition) => condition.field && condition.value),
  })).filter((group) => group.conditions.length > 0);
  return productRuleTreeSchema.safeParse({ combinator: text(formData, "combinator") || "AND", groups });
}

export async function createProductSetAction(formData: FormData) {
  const workspaceId = formWorkspaceId(formData);
  await requireWorkspaceRole(workspaceId, MembershipRole.OPERATOR);
  const name = z.string().trim().min(2).max(80).safeParse(formData.get("name"));
  if (!name.success) noticeRedirect(PATH, workspaceId, { error: "Enter a product set name (2–80 characters)." });
  const rules = parseRuleTree(formData);
  if (!rules.success) {
    noticeRedirect(PATH, workspaceId, { error: rules.error.issues[0]?.message ?? "Add at least one valid condition." });
  }

  const destinations = [];
  const metaCatalogId = text(formData, "metaCatalogId");
  if (metaCatalogId) {
    if (!/^\d+$/.test(metaCatalogId)) noticeRedirect(PATH, workspaceId, { error: "Meta catalog ID must be numeric." });
    const settings = destinationSettingsSchema.safeParse({ itemIdTemplate: text(formData, "metaItemIdTemplate") || undefined });
    if (!settings.success) noticeRedirect(PATH, workspaceId, { error: "Meta item ID template is invalid." });
    destinations.push({ platform: Platform.META, externalCatalogId: metaCatalogId, settings: settings.data });
  }
  const googleLabel = text(formData, "googleLabelIndex");
  if (googleLabel) {
    const index = Number(googleLabel);
    const settings = destinationSettingsSchema.safeParse({
      itemIdTemplate: text(formData, "googleItemIdTemplate") || undefined,
      country: text(formData, "googleCountry").toUpperCase() || undefined,
    });
    if (!Number.isInteger(index) || index < 0 || index > 4 || !settings.success) {
      noticeRedirect(PATH, workspaceId, { error: "Google destination needs a label index 0–4 and a 2-letter country code." });
    }
    destinations.push({
      platform: Platform.GOOGLE_ADS,
      externalCatalogId: text(formData, "merchantCenterId") || null,
      customLabelIndex: index,
      customLabelValue: text(formData, "googleLabelValue").slice(0, 100) || name.data,
      settings: settings.data,
    });
  }

  const productSet = await prisma.productSet.create({
    data: {
      workspaceId,
      name: name.data,
      description: text(formData, "description").slice(0, 500) || null,
      rules: rules.data,
      destinations: { create: destinations },
    },
    select: { id: true },
  });
  const matched = await evaluateProductSet(productSet.id);
  revalidatePath(PATH);
  noticeRedirect(PATH, workspaceId, { success: `Product set "${name.data}" saved with ${matched} matching product${matched === 1 ? "" : "s"}.` });
}

async function loadProductSet(formData: FormData) {
  const workspaceId = formWorkspaceId(formData);
  await requireWorkspaceRole(workspaceId, MembershipRole.OPERATOR);
  const productSetId = text(formData, "productSetId");
  const productSet = productSetId
    ? await prisma.productSet.findFirst({ where: { id: productSetId, workspaceId }, select: { id: true, name: true } })
    : null;
  if (!productSet) noticeRedirect(PATH, workspaceId, { error: "Product set not found." });
  return { workspaceId, productSet };
}

export async function evaluateProductSetAction(formData: FormData) {
  const { workspaceId, productSet } = await loadProductSet(formData);
  const matched = await evaluateProductSet(productSet.id);
  revalidatePath(PATH);
  noticeRedirect(PATH, workspaceId, { success: `"${productSet.name}" matches ${matched} product${matched === 1 ? "" : "s"}.` });
}

export async function publishProductSetAction(formData: FormData) {
  const { workspaceId, productSet } = await loadProductSet(formData);
  const result = await publishProductSet(productSet.id);
  revalidatePath(PATH);
  if (result.errors.length) {
    noticeRedirect(PATH, workspaceId, { error: `Published with errors – ${result.errors.join("; ").slice(0, 400)}` });
  }
  noticeRedirect(PATH, workspaceId, {
    success: `"${productSet.name}" published to ${result.destinations} destination${result.destinations === 1 ? "" : "s"} (${result.matched} products).`,
  });
}

export async function archiveProductSetAction(formData: FormData) {
  const { workspaceId, productSet } = await loadProductSet(formData);
  await prisma.productSet.update({ where: { id: productSet.id }, data: { status: ProductSetStatus.ARCHIVED } });
  revalidatePath(PATH);
  noticeRedirect(PATH, workspaceId, { success: `"${productSet.name}" archived; it will no longer refresh automatically.` });
}
