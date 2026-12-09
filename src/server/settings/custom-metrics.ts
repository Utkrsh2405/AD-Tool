"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import type { CustomMetricDef } from "@/lib/metrics/types";
import { METRICS } from "@/lib/metrics/registry";
import { getOverview, parseFilters } from "@/server/analytics";
import { compile, evaluateCustomMetrics } from "@/lib/formula/index";
import { fail, guard, NO_PERMISSION, validateMetricKey, type ActionResult } from "./common";

const FORMATS = ["number", "percent", "inr", "multiplier"];
const MAX_METRICS = 50;
const MAX_CONSTANTS = 20;
const BASE_KEYS = METRICS.map((m) => m.key);

export interface MetricInput {
  id?: string;
  key: string;
  label: string;
  formula: string;
  format: string;
  description?: string;
  variables: Record<string, number>;
}

function checkConstants(v: Record<string, number>, customKeys: string[] = []): string | null {
  const baseKeys = new Set(BASE_KEYS);
  if (Object.keys(v).length > MAX_CONSTANTS) return `Use at most ${MAX_CONSTANTS} constants.`;
  for (const [k, n] of Object.entries(v)) {
    if (validateMetricKey(k)) return `Constant name "${k}" is not valid.`;
    if (baseKeys.has(k)) return `"${k}" is already a built-in number. Pick another name.`;
    if (customKeys.includes(k)) return `"${k}" is already one of your metrics. Pick another name.`;
    if (typeof n !== "number" || !Number.isFinite(n)) return `Constant "${k}" must be a number.`;
  }
  return null;
}

async function validate(orgId: string, i: MetricInput): Promise<string | null> {
  if (!i.label.trim() || i.label.length > 80) return "Give your metric a name.";
  const keyErr = validateMetricKey(i.key, BASE_KEYS);
  if (keyErr) return keyErr;
  if (!FORMATS.includes(i.format)) return "Pick a format.";
  const others = await db.customMetric.findMany({
    where: { orgId, NOT: { id: i.id ?? "" } },
    select: { key: true, formula: true, variables: true },
  });
  const otherKeys = others.map((o) => o.key);
  const cErr = checkConstants(i.variables, otherKeys);
  if (cErr) return cErr;
  const allowed = [...BASE_KEYS, ...otherKeys, ...Object.keys(i.variables)];
  const c = compile(i.formula, allowed);
  if (!c.ok) return c.error;
  // Cycle check: does any path from this metric lead back to itself through other custom metrics?
  const deps = new Map<string, string[]>();
  for (const o of others) {
    const oc = compile(o.formula, [...BASE_KEYS, ...otherKeys, i.key, ...Object.keys((o.variables as Record<string, number> | null) ?? {})]);
    deps.set(o.key, oc.ok ? oc.variables.filter((v) => v === i.key || otherKeys.includes(v)) : []);
  }
  deps.set(i.key, c.variables.filter((v) => otherKeys.includes(v)));
  const seen = new Set<string>();
  const walk = (k: string): boolean => {
    for (const d of deps.get(k) ?? []) {
      if (d === i.key) return true;
      if (!seen.has(d)) { seen.add(d); if (walk(d)) return true; }
    }
    return false;
  };
  if (walk(i.key)) return "This metric would depend on itself through another custom metric. Remove the loop.";
  return null;
}

export async function saveCustomMetricAction(i: MetricInput): Promise<ActionResult<{ id: string }>> {
  const ctx = await guard("ANALYST");
  if (!ctx) return fail(NO_PERMISSION);
  const err = await validate(ctx.orgId, i);
  if (err) return fail(err);
  const dup = await db.customMetric.findFirst({
    where: { orgId: ctx.orgId, key: i.key, NOT: { id: i.id ?? "" } },
    select: { id: true },
  });
  if (dup) return fail("You already have a metric with that key.");
  const data = {
    key: i.key,
    label: i.label.trim(),
    formula: i.formula.trim(),
    format: i.format,
    description: i.description?.trim().slice(0, 300) || null,
    variables: i.variables,
  };
  let id: string;
  if (i.id) {
    const r = await db.customMetric.updateMany({ where: { id: i.id, orgId: ctx.orgId }, data });
    if (!r.count) return fail("Metric not found.");
    id = i.id;
  } else {
    const n = await db.customMetric.count({ where: { orgId: ctx.orgId } });
    if (n >= MAX_METRICS) return fail(`You can save up to ${MAX_METRICS} metrics. Delete one first.`);
    const row = await db.customMetric.create({ data: { ...data, orgId: ctx.orgId, createdById: ctx.userId }, select: { id: true } });
    id = row.id;
  }
  revalidatePath("/metrics");
  revalidatePath("/overview");
  return { ok: true, message: "Metric saved.", id };
}

export async function deleteCustomMetricAction(id: string): Promise<ActionResult> {
  const ctx = await guard("ANALYST");
  if (!ctx) return fail(NO_PERMISSION);
  const r = await db.customMetric.deleteMany({ where: { id, orgId: ctx.orgId } });
  if (!r.count) return fail("Metric not found.");
  revalidatePath("/metrics");
  revalidatePath("/overview");
  return { ok: true, message: "Metric deleted." };
}

export async function togglePinAction(id: string, pinned: boolean): Promise<ActionResult> {
  const ctx = await guard("ANALYST");
  if (!ctx) return fail(NO_PERMISSION);
  const r = await db.customMetric.updateMany({ where: { id, orgId: ctx.orgId }, data: { isPinned: pinned } });
  if (!r.count) return fail("Metric not found.");
  revalidatePath("/metrics");
  revalidatePath("/overview");
  return { ok: true, message: pinned ? "Pinned to your dashboard." : "Unpinned." };
}

export async function duplicateCustomMetricAction(id: string): Promise<ActionResult<{ id: string }>> {
  const ctx = await guard("ANALYST");
  if (!ctx) return fail(NO_PERMISSION);
  const src = await db.customMetric.findFirst({ where: { id, orgId: ctx.orgId } });
  if (!src) return fail("Metric not found.");
  const all = await db.customMetric.findMany({ where: { orgId: ctx.orgId }, select: { key: true } });
  if (all.length >= MAX_METRICS) return fail(`You can save up to ${MAX_METRICS} metrics.`);
  const keys = new Set(all.map((k) => k.key));
  let key = `${src.key.slice(0, 34)}_copy`;
  let n = 2;
  while (keys.has(key)) key = `${src.key.slice(0, 32)}_copy${n++}`;
  const row = await db.customMetric.create({
    data: {
      orgId: ctx.orgId,
      key,
      label: `${src.label} (copy)`.slice(0, 80),
      formula: src.formula,
      format: src.format,
      description: src.description,
      variables: src.variables ?? undefined,
      createdById: ctx.userId,
    },
    select: { id: true },
  });
  revalidatePath("/metrics");
  return { ok: true, message: "Duplicated.", id: row.id };
}

function dayStr(tz: string, msAgo: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(Date.now() - msAgo));
}

/** Live preview over the last 30 complete days, using the (possibly unsaved) formula. ANALYST+ (runs the full overview query). */
export async function previewCustomMetricAction(
  i: Pick<MetricInput, "formula" | "variables">,
): Promise<ActionResult<{ value: number | null }>> {
  const ctx = await guard("ANALYST");
  if (!ctx) return fail(NO_PERMISSION);
  const org = await db.organization.findUniqueOrThrow({ where: { id: ctx.orgId }, select: { timezone: true } });
  const customs = await db.customMetric.findMany({
    where: { orgId: ctx.orgId },
    select: { key: true, label: true, formula: true, format: true, variables: true },
  });
  const customKeys = customs.map((c) => c.key);
  const cErr = checkConstants(i.variables, customKeys);
  if (cErr) return fail(cErr);
  const c = compile(i.formula, [...BASE_KEYS, ...customKeys, ...Object.keys(i.variables)]);
  if (!c.ok) return fail(c.error);
  const filters = {
    ...parseFilters({}, org.timezone),
    from: dayStr(org.timezone, 30 * 86_400_000),
    to: dayStr(org.timezone, 86_400_000),
    compare: "none" as const,
  };
  const data = await getOverview(ctx.orgId, filters);
  const PREVIEW_KEY = "preview_metric_";
  const defs: CustomMetricDef[] = [
    ...customs.map((m) => ({
      key: m.key, label: m.label, formula: m.formula, format: m.format as CustomMetricDef["format"],
      variables: (m.variables as Record<string, number> | null) ?? undefined,
    })),
    { key: PREVIEW_KEY, label: "Preview", formula: i.formula, format: "number", variables: i.variables },
  ];
  const value = evaluateCustomMetrics(defs, data.current)[PREVIEW_KEY] ?? null;
  return { ok: true, message: "Preview ready", value };
}
