import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { fanOut, refreshTokens } from "../../../../../worker/schedules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

async function handle(req: Request, { params }: { params: Promise<{ job: string }> }) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { job } = await params;
  switch (job) {
    case "intraday":
      return NextResponse.json({ enqueued: await fanOut("INTRADAY") });
    case "nightly":
      return NextResponse.json({ enqueued: await fanOut("NIGHTLY") });
    case "refresh-tokens":
      return NextResponse.json({ checked: await refreshTokens() });
    default:
      return NextResponse.json({ error: "unknown job" }, { status: 404 });
  }
}
export const GET = handle;
export const POST = handle;
