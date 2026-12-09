import { getOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { logAudit } from "@/server/audit";
import { buildChannelCsv } from "@/server/feeds/queries";

export const dynamic = "force-dynamic";

/** GET /catalog-manager/feeds/:id/export?channel=google|meta  -> mapped CSV download. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getOrgContext();
  if (!ctx) return new Response("Please sign in.", { status: 401 });
  if (!hasRole(ctx.role, "ANALYST")) return new Response("You do not have permission to do this.", { status: 403 });
  const { id } = await params;
  const ch = new URL(req.url).searchParams.get("channel")?.toUpperCase();
  if (ch !== "GOOGLE" && ch !== "META") return new Response("Choose google or meta.", { status: 400 });
  const built = await buildChannelCsv(ctx.orgId, id, ch);
  if (!built.ok) return new Response(built.error, { status: 404 });
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.export", entity: "Feed", entityId: id, after: { channel: ch, rows: built.rows } });
  return new Response("﻿" + built.csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${built.filename}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
