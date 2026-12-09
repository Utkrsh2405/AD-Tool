"use server";
import { revalidatePath } from "next/cache";
import type { Platform } from "@prisma/client";
import { db } from "@/server/db";
import { fail, guard, NO_PERMISSION, type ActionResult } from "./common";

export interface TargetInput {
  month: string; // YYYY-MM
  platform: Platform | "TOTAL";
  spendBudget: string;
  revenueTarget: string;
  roasTarget: string;
}

function num(s: string): number | null | "bad" {
  const t = s.replace(/[,\s₹]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n < 1e12 ? Math.round(n * 100) / 100 : "bad";
}

export async function saveTargetAction(i: TargetInput): Promise<ActionResult> {
  const ctx = await guard("ADMIN");
  if (!ctx) return fail(NO_PERMISSION);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(i.month)) return fail("Pick a valid month.");
  if (!["TOTAL", "META", "GOOGLE"].includes(i.platform)) return fail("Invalid platform.");
  const spend = num(i.spendBudget);
  const rev = num(i.revenueTarget);
  const roas = num(i.roasTarget);
  if (spend === "bad" || rev === "bad" || roas === "bad") return fail("Enter numbers only.");
  const month = new Date(`${i.month}-01T00:00:00.000Z`);
  const platform = i.platform === "TOTAL" ? null : i.platform;
  // Nullable platform in a compound unique can't be used with upsert.
  const existing = await db.target.findFirst({ where: { orgId: ctx.orgId, month, platform }, select: { id: true } });
  const data = { spendBudget: spend, revenueTarget: rev, roasTarget: roas };
  if (existing) await db.target.update({ where: { id: existing.id }, data });
  else await db.target.create({ data: { orgId: ctx.orgId, month, platform, ...data } });
  revalidatePath("/settings/targets");
  revalidatePath("/overview");
  return { ok: true, message: "Target saved." };
}
