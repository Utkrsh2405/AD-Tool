import { NextResponse } from "next/server";
import { hasRole } from "@/server/rbac";
import { getOrgContext } from "@/server/session";
import { MAX_VIDEO_BYTES, createAssetFromBuffer, listAssets } from "@/server/creatives/assets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json({ assets: await listAssets(ctx.orgId) });
}

/**
 * Multipart upload. Field name "file" (repeatable). Responds per file so one bad file does not
 * block the rest: { results: [{ filename, ok, asset? , error? }] }.
 * Note: the body is buffered in memory (cap 200 MB per request), no streaming parser is bundled.
 */
export async function POST(req: Request) {
  const ctx = await getOrgContext();
  if (!ctx) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!hasRole(ctx.role, "MARKETER")) {
    return NextResponse.json({ error: "You need Marketer access to upload files." }, { status: 403 });
  }
  const lenHeader = req.headers.get("content-length");
  const len = Number(lenHeader ?? 0);
  // Chunked bodies have no length and would be buffered unbounded by formData(), so refuse them.
  if (lenHeader === null || !Number.isFinite(len) || len <= 0) {
    return NextResponse.json({ error: "We could not tell how big this upload is. Please try again from the Creatives page." }, { status: 411 });
  }
  if (len > MAX_VIDEO_BYTES + 2 * 1024 * 1024) {
    return NextResponse.json({ error: "That upload is too large. Videos can be up to 200 MB." }, { status: 413 });
  }
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return NextResponse.json({ error: "Send the file as multipart form data." }, { status: 415 });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "We could not read that upload. Please try again." }, { status: 400 });
  }
  const files = form.getAll("file").filter((f): f is File => typeof f !== "string");
  if (files.length === 0) return NextResponse.json({ error: "No file was attached." }, { status: 400 });
  if (files.length > 20) return NextResponse.json({ error: "Upload up to 20 files at a time." }, { status: 400 });

  const results: { filename: string; ok: boolean; asset?: unknown; error?: string }[] = [];
  for (const f of files) {
    try {
      const r = await createAssetFromBuffer({
        orgId: ctx.orgId,
        userId: ctx.userId,
        filename: f.name,
        bytes: Buffer.from(await f.arrayBuffer()),
      });
      results.push(r.ok ? { filename: f.name, ok: true, asset: r.asset } : { filename: f.name, ok: false, error: r.error });
    } catch (e) {
      console.error("[assets] upload failed", e instanceof Error ? e.message : e);
      results.push({ filename: f.name, ok: false, error: "We could not save this file. Please try again." });
    }
  }
  return NextResponse.json({ results });
}
