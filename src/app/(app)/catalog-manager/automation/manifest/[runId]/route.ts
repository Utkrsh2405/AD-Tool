import { getOrgContext } from "@/server/session";
import { manifestFor } from "@/server/overlays/store";
import { manifestCsv } from "@/lib/overlays/core";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ runId: string }> }) {
  const ctx = await getOrgContext();
  if (!ctx) return new Response("Please sign in.", { status: 401 });
  const { runId } = await params;
  const m = await manifestFor(ctx.orgId, runId);
  if (!m) return new Response("That run was not found.", { status: 404 });
  return new Response(manifestCsv(m.rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="overlay-manifest-${m.run.at.slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
