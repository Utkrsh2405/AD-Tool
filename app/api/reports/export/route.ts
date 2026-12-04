import { MembershipRole } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { AuthorizationError, requireWorkspaceRole } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { buildReport, isReportType, reportTypes } from "@/lib/reports/build";
import { toCsv } from "@/lib/reports/csv";
import { isoDate, resolveDashboardFilters, resolveDateRange } from "@/lib/view-params";

export async function GET(request: NextRequest) {
  // Exports write a Report row, so only same-site navigations may trigger them.
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Cross-site export requests are not allowed." }, { status: 403 });
  }
  const params = request.nextUrl.searchParams;
  const get = (key: string) => params.get(key) ?? undefined;
  const workspaceId = get("workspace");
  const type = get("type");
  if (!workspaceId) {
    return NextResponse.json({ error: "workspace is required." }, { status: 400 });
  }
  if (!isReportType(type)) {
    return NextResponse.json({ error: "Unsupported report type." }, { status: 400 });
  }

  try {
    await requireWorkspaceRole(workspaceId, MembershipRole.VIEWER);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, currency: true },
  });
  if (!workspace) return NextResponse.json({ error: "Workspace was not found." }, { status: 404 });

  const range = resolveDateRange(get);
  const filters = resolveDashboardFilters(get);
  const report = await prisma.report.create({
    data: {
      workspaceId,
      name: `${reportTypes[type]} ${isoDate(range.rangeStart)} – ${isoDate(range.rangeEnd)}`,
      reportType: type,
      format: "CSV",
      parameters: { start: isoDate(range.rangeStart), end: isoDate(range.rangeEnd), filters },
      status: "RUNNING",
    },
    select: { id: true },
  });

  try {
    const built = await buildReport(type, workspace, range.currentRange, range.previousRange, filters);
    const csv = toCsv(built.header, built.rows);
    await prisma.report.update({
      where: { id: report.id },
      data: { status: "COMPLETED", generatedAt: new Date() },
    });
    const filename = `adtool-${type}-${isoDate(range.rangeStart)}-to-${isoDate(range.rangeEnd)}.csv`;
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    await prisma.report.update({ where: { id: report.id }, data: { status: "FAILED" } });
    throw error;
  }
}
