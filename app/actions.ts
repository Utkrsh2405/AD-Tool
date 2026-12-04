"use server";

import { CampaignCategory, MembershipRole } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireWorkspaceRole } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { validateFormula } from "@/lib/metrics/formula";

export async function createWorkspaceAction(formData: FormData) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) throw new Error("Sign in before creating a workspace.");

  const parsed = z.string().trim().min(2).max(80).safeParse(formData.get("name"));
  if (!parsed.success) redirect("/?workspaceError=Enter%20a%20workspace%20name%20(2%E2%80%9380%20characters).");

  const workspace = await prisma.workspace.create({
    data: {
      name: parsed.data,
      memberships: { create: { userId, role: MembershipRole.OWNER } },
    },
    select: { id: true },
  });
  redirect(`/?workspace=${encodeURIComponent(workspace.id)}`);
}

export async function createMetricAction(formData: FormData) {
  const workspaceId = formData.get("workspaceId");
  if (typeof workspaceId !== "string" || !workspaceId) {
    redirect("/?metricError=Workspace%20is%20required.");
  }
  await requireWorkspaceRole(workspaceId, MembershipRole.ANALYST);

  const parsed = z.object({
    name: z.string().trim().min(2).max(60),
    formula: z.string().trim().min(1).max(300),
    format: z.enum(["number", "currency"]),
  }).safeParse({
    name: formData.get("name"),
    formula: formData.get("formula"),
    format: formData.get("format"),
  });
  if (!parsed.success) {
    redirect(`/?workspace=${encodeURIComponent(workspaceId)}&metricError=Enter%20a%20name%20and%20formula.`);
  }

  try {
    validateFormula(parsed.data.formula);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Formula is invalid.";
    redirect(
      `/?workspace=${encodeURIComponent(workspaceId)}&metricError=${encodeURIComponent(message)}`,
    );
  }

  const key = parsed.data.name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!key) {
    redirect(`/?workspace=${encodeURIComponent(workspaceId)}&metricError=Metric%20name%20needs%20letters%20or%20numbers.`);
  }

  await prisma.metricDefinition.upsert({
    where: { workspaceId_key: { workspaceId, key } },
    create: {
      workspaceId, name: parsed.data.name, key, formula: parsed.data.formula,
      format: parsed.data.format, isPinned: true,
    },
    update: {
      name: parsed.data.name, formula: parsed.data.formula,
      format: parsed.data.format, isPinned: true,
    },
  });
  revalidatePath("/");
  redirect(`/?workspace=${encodeURIComponent(workspaceId)}&metricSaved=1`);
}

export async function setCampaignCategoryAction(formData: FormData) {
  const workspaceId = formData.get("workspaceId");
  const campaignId = formData.get("campaignId");
  const category = formData.get("category");
  const parsed = z.object({
    workspaceId: z.string().min(1),
    campaignId: z.string().min(1),
    category: z.nativeEnum(CampaignCategory),
  }).safeParse({ workspaceId, campaignId, category });
  if (!parsed.success) throw new Error("Campaign classification request is invalid.");

  await requireWorkspaceRole(parsed.data.workspaceId, MembershipRole.OPERATOR);
  const campaign = await prisma.adCampaign.findFirst({
    where: { id: parsed.data.campaignId, workspaceId: parsed.data.workspaceId },
    select: { id: true },
  });
  if (!campaign) throw new Error("Campaign was not found in this workspace.");

  await prisma.campaignClassification.upsert({
    where: { campaignId: campaign.id },
    create: {
      workspaceId: parsed.data.workspaceId,
      campaignId: campaign.id,
      category: parsed.data.category,
    },
    update: { category: parsed.data.category, source: "MANUAL" },
  });
  revalidatePath("/");
}

export async function saveMonthlyBudgetAction(formData: FormData) {
  const parsed = z.object({
    workspaceId: z.string().min(1),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    amount: z.coerce.number().finite().positive().max(1_000_000_000),
  }).safeParse({
    workspaceId: formData.get("workspaceId"),
    month: formData.get("month"),
    amount: formData.get("amount"),
  });
  if (!parsed.success) throw new Error("Budget target must include a valid month and positive amount.");

  await requireWorkspaceRole(parsed.data.workspaceId, MembershipRole.ANALYST);
  const workspace = await prisma.workspace.findUnique({
    where: { id: parsed.data.workspaceId },
    select: { currency: true },
  });
  if (!workspace) throw new Error("Workspace was not found.");

  const month = new Date(`${parsed.data.month}-01T00:00:00.000Z`);
  await prisma.budgetTarget.upsert({
    where: {
      workspaceId_month_channel_category: {
        workspaceId: parsed.data.workspaceId,
        month,
        channel: "ALL",
        category: CampaignCategory.PERFORMANCE,
      },
    },
    create: {
      workspaceId: parsed.data.workspaceId,
      month,
      channel: "ALL",
      category: CampaignCategory.PERFORMANCE,
      amount: parsed.data.amount,
      currency: workspace.currency,
    },
    update: { amount: parsed.data.amount, currency: workspace.currency },
  });
  revalidatePath("/");
}
