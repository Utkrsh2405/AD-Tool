import { NextResponse } from "next/server";
import { getOrgContext } from "@/server/session";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const conns = await db.connection.findMany({
    where: { orgId: ctx.orgId },
    select: { id: true, platform: true, displayName: true, status: true },
    orderBy: { createdAt: "asc" },
  });
  const connections = await Promise.all(
    conns.map(async (c) => ({
      platform: c.platform,
      displayName: c.displayName,
      status: c.status,
      latestRun: await db.syncRun.findFirst({
        where: { orgId: ctx.orgId, connectionId: c.id },
        orderBy: { createdAt: "desc" },
        select: { kind: true, status: true, progressPct: true, rowsUpserted: true, error: true, startedAt: true, finishedAt: true },
      }),
    })),
  );
  return NextResponse.json({ connections });
}
