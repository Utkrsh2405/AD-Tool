import { NextResponse } from "next/server";
import { hasRole } from "@/server/rbac";
import { getOrgContext } from "@/server/session";
import { deleteAsset, renameAsset } from "@/server/creatives/assets";
import { assertSafeKey, getObjectStream, verifyAssetToken } from "@/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIME: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

type Ctx = { params: Promise<{ key: string[] }> };

/**
 * GET /api/assets/<orgId>/<file>: serves a stored file.
 * Allowed with a valid ?exp&token (signed link) or a session whose org owns the key prefix.
 */
export async function GET(req: Request, { params }: Ctx) {
  const parts = (await params).key;
  let key: string;
  try {
    key = assertSafeKey(parts.map(decodeURIComponent).join("/"));
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
  const url = new URL(req.url);
  let allowed = verifyAssetToken(key, url.searchParams.get("exp"), url.searchParams.get("token"));
  if (!allowed) {
    const ctx = await getOrgContext();
    if (!ctx) return new NextResponse("Please sign in", { status: 401 });
    allowed = key.split("/")[0] === ctx.orgId;
  }
  if (!allowed) return new NextResponse("Not found", { status: 404 });

  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  const type = MIME[ext];
  if (!type) return new NextResponse("Not found", { status: 404 });

  let range: { start: number; end?: number } | undefined;
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (m) range = { start: Number(m[1]), end: m[2] ? Number(m[2]) : undefined };

  const obj = await getObjectStream(key, range);
  if (!obj) return new NextResponse("Not found", { status: 404 });
  if (obj.outOfRange) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${obj.size ?? 0}` } });
  const headers: Record<string, string> = {
    "Content-Type": type,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=3600",
    "Accept-Ranges": "bytes",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  if (obj.length !== undefined) headers["Content-Length"] = String(obj.length);
  if (obj.range && obj.size !== undefined) {
    headers["Content-Range"] = `bytes ${obj.range.start}-${obj.range.end}/${obj.size}`;
    return new NextResponse(obj.stream, { status: 206, headers });
  }
  return new NextResponse(obj.stream, { status: 200, headers });
}

/** DELETE /api/assets/<assetId>: ADMIN+, refused while a saved draft uses the file. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!hasRole(ctx.role, "ADMIN")) return NextResponse.json({ error: "Only admins can delete files." }, { status: 403 });
  const parts = (await params).key;
  if (parts.length !== 1) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const r = await deleteAsset(ctx.orgId, ctx.userId, parts[0]!);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}

/** PATCH /api/assets/<assetId> with { name }: MARKETER+. */
export async function PATCH(req: Request, { params }: Ctx) {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!hasRole(ctx.role, "MARKETER")) return NextResponse.json({ error: "You need Marketer access." }, { status: 403 });
  const parts = (await params).key;
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  if (parts.length !== 1 || typeof body?.name !== "string") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const ok = await renameAsset(ctx.orgId, ctx.userId, parts[0]!, body.name);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Could not rename that file." }, { status: 400 });
}
