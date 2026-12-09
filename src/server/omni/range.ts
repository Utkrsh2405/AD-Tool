import { db } from "@/server/db";
import { parseFilters } from "@/lib/metrics/registry";

export async function resolveRange(orgId: string, sp: Record<string, string | string[] | undefined>) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId }, select: { timezone: true } });
  const f = parseFilters(sp, org.timezone);
  return { from: f.from, to: f.to, tz: org.timezone, preset: typeof sp.preset === "string" ? sp.preset : undefined };
}
