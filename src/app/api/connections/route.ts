import { NextResponse } from "next/server";
import { getOrgContext } from "@/server/session";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Safe columns only: never select token fields.
  const connections = await db.connection.findMany({
    where: { orgId: ctx.orgId },
    select: { id: true, platform: true, status: true, displayName: true, lastError: true, expiresAt: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({ connections });
}
