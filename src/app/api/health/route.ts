import { NextResponse } from "next/server";
import { checkDatabase } from "@/server/setup-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public liveness probe for uptime monitors. Returns no secrets and no env names. */
export async function GET() {
  const db = await checkDatabase();
  return NextResponse.json({ ok: db, db, time: new Date().toISOString() }, { status: db ? 200 : 503, headers: { "cache-control": "no-store" } });
}
