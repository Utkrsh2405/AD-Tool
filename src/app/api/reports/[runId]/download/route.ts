import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { getOrgContext } from "@/server/session";
import { getObjectStream } from "@/server/storage";
import { FORMAT_META, reportFileName } from "@/server/reports/build";
import { dateToDay } from "@/server/analytics/filters";

export const dynamic = "force-dynamic";

const TITLES = { DSR: "Daily Sales Report", MOM_EXECUTIVE: "Month-over-Month Executive View", PRODUCT_CREATIVE_MATRIX: "Product and Creative Matrix", PRODUCT_ANALYTICS: "Product Analytics", CUSTOM: "Custom report" } as const;

/** Any signed-in member of the org (VIEWER and up) can download that org's finished reports. */
export async function GET(_req: Request, { params }: { params: Promise<{ runId: string }> }) {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const { runId } = await params;
  const run = await db.reportRun.findFirst({
    where: { id: runId, report: { orgId: ctx.orgId } },
    include: { report: { select: { kind: true } } },
  });
  if (!run) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  if (run.status !== "SUCCESS" || !run.fileUrl) return NextResponse.json({ error: "This report is not ready." }, { status: 409 });

  // The stored value is a storage key; it must live under this org's folder and contain no traversal.
  const key = run.fileUrl;
  const prefix = `reports/${ctx.orgId}/`;
  if (!key.startsWith(prefix) || key.includes("..") || key.includes("\\") || key.includes("//")) {
    return NextResponse.json({ error: "Report not found." }, { status: 404 });
  }

  try {
    const obj = await getObjectStream(key);
    if (!obj) throw new Error("storage");
    const name = reportFileName(
      { title: TITLES[run.report.kind], from: dateToDay(run.periodStart), to: dateToDay(run.periodEnd) },
      run.format,
    );
    return new Response(obj.stream, {
      headers: {
        "Content-Type": FORMAT_META[run.format].mime,
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "We could not fetch the file. Please try again." }, { status: 502 });
  }
}
