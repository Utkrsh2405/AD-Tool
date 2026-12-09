import { getOrgContext } from "@/server/session";
import { hasRole } from "@/server/rbac";
import { db } from "@/server/db";
import { logAudit } from "@/server/audit";
import { decodeBytes, parseFeed } from "@/lib/feeds/parse";
import { CSV_PREFIX, MAX_CSV_UPLOAD, writeLog } from "@/server/feeds/pipeline";

export const dynamic = "force-dynamic";

/** POST multipart (name, file): creates a feed from an uploaded CSV/TSV/XML/JSON file (up to 5 MB). */
export async function POST(req: Request) {
  const ctx = await getOrgContext();
  if (!ctx) return Response.json({ ok: false, error: "Please sign in." }, { status: 401 });
  if (!hasRole(ctx.role, "MARKETER")) return Response.json({ ok: false, error: "You do not have permission to do this." }, { status: 403 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_CSV_UPLOAD + 100_000) return Response.json({ ok: false, error: "That file is bigger than 5 MB." }, { status: 413 });
  let form: FormData;
  try { form = await req.formData(); } catch { return Response.json({ ok: false, error: "We could not read the upload." }, { status: 400 }); }
  const file = form.get("file");
  const name = String(form.get("name") ?? "").trim();
  if (!name || name.length > 80) return Response.json({ ok: false, error: "Give your feed a name (up to 80 characters)." }, { status: 400 });
  if (!(file instanceof File) || file.size === 0) return Response.json({ ok: false, error: "Choose a file to upload." }, { status: 400 });
  if (file.size > MAX_CSV_UPLOAD) return Response.json({ ok: false, error: "That file is bigger than 5 MB." }, { status: 413 });
  if ((await db.feed.count({ where: { orgId: ctx.orgId } })) >= 25) return Response.json({ ok: false, error: "You can have up to 25 feeds." }, { status: 400 });
  const text = decodeBytes(new Uint8Array(await file.arrayBuffer()));
  const parsed = parseFeed(text, file.name);
  if (parsed.rows.length === 0) return Response.json({ ok: false, error: parsed.errors[0] ?? "No products were found in that file." }, { status: 400 });
  // Stored as text. Non-CSV formats are kept as-is and re-detected when read.
  const feed = await db.feed.create({
    data: { orgId: ctx.orgId, name, sourceKind: "CSV", sourceRef: CSV_PREFIX + text, lastFetchAt: new Date(), lastRowCount: parsed.rows.length, status: "ACTIVE" },
    select: { id: true },
  });
  await writeLog(feed.id, ctx.orgId, "FETCH", "INFO", `Uploaded ${file.name.slice(0, 80)}: found ${parsed.rows.length.toLocaleString("en-IN")} rows and ${parsed.columns.length} columns (${parsed.format.toUpperCase()}).`);
  for (const w of parsed.warnings.slice(0, 10)) await writeLog(feed.id, ctx.orgId, "FETCH", "WARN", w);
  await logAudit({ orgId: ctx.orgId, userId: ctx.userId, action: "feed.create", entity: "Feed", entityId: feed.id, after: { name, sourceKind: "CSV", rows: parsed.rows.length } });
  return Response.json({ ok: true, id: feed.id });
}
