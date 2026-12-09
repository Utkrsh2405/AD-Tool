import { randomBytes } from "node:crypto";
import { db } from "../db";
import { logAudit } from "../audit";
import { deleteObject, keyFromUrl, putObject } from "../storage";
import { detectMedia, aspectInfo } from "./dimensions";

export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export interface AssetView {
  id: string;
  kind: "IMAGE" | "VIDEO";
  name: string;
  /** Session-protected app URL (works in <img>/<video> for signed-in users). */
  url: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sizeBytes: number | null;
  aspect: string | null;
  aspectWarning: string | null;
  usageCount: number;
  createdAt: string;
}

type Row = Awaited<ReturnType<typeof db.creativeAsset.findFirstOrThrow>>;

function toView(r: Row, usage: Map<string, number>): AssetView {
  const a = aspectInfo(r.width, r.height);
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    url: r.url,
    width: r.width,
    height: r.height,
    durationSec: r.durationSec,
    sizeBytes: r.sizeBytes === null ? null : Number(r.sizeBytes),
    aspect: a?.label ?? null,
    aspectWarning:
      a && !a.exact ? `Not a standard ad shape (closest is ${a.label}). It may be cropped. Best: 1:1, 4:5, 9:16 or 1.91:1.` : null,
    usageCount: usage.get(r.id) ?? 0,
    createdAt: r.createdAt.toISOString(),
  };
}

/** How many saved drafts reference each asset id (Meta creatives, PMax images and logo). */
export async function assetUsage(orgId: string): Promise<Map<string, number>> {
  const drafts = await db.campaignDraft.findMany({ where: { orgId }, select: { spec: true }, take: 1000 });
  const m = new Map<string, number>();
  for (const d of drafts) {
    const s = d.spec as {
      meta?: { creatives?: { assetId?: string }[] };
      google?: { pmax?: { imageAssetIds?: string[]; logoAssetId?: string } };
    } | null;
    const ids = new Set<string>();
    for (const c of s?.meta?.creatives ?? []) if (c.assetId) ids.add(c.assetId);
    for (const i of s?.google?.pmax?.imageAssetIds ?? []) ids.add(i);
    if (s?.google?.pmax?.logoAssetId) ids.add(s.google.pmax.logoAssetId);
    for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  }
  return m;
}

export async function listAssets(orgId: string): Promise<AssetView[]> {
  const [rows, usage] = await Promise.all([
    db.creativeAsset.findMany({ where: { orgId }, orderBy: { createdAt: "desc" }, take: 500 }),
    assetUsage(orgId),
  ]);
  return rows.map((r) => toView(r, usage));
}

export type UploadResult = { ok: true; asset: AssetView } | { ok: false; error: string; status: number };

const safeName = (n: string) =>
  n.replace(/\.[^.]+$/, "").replace(/[^\w\- ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled";

/** Validates bytes (magic numbers, size, dimensions), stores them and creates the row. */
export async function createAssetFromBuffer(args: {
  orgId: string;
  userId: string;
  filename: string;
  bytes: Buffer;
}): Promise<UploadResult> {
  const d = detectMedia(args.bytes);
  if (!d) return { ok: false, status: 415, error: "This file type is not supported. Use JPG, PNG, WebP, MP4 or MOV." };
  const limit = d.kind === "IMAGE" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (args.bytes.length > limit) {
    return { ok: false, status: 413, error: `This ${d.kind === "IMAGE" ? "image" : "video"} is too large. The limit is ${limit / 1024 / 1024} MB.` };
  }
  const key = `${args.orgId}/${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.${d.ext}`;
  const { url } = await putObject(key, args.bytes, d.mime);
  const row = await db.creativeAsset.create({
    data: {
      orgId: args.orgId,
      kind: d.kind,
      name: safeName(args.filename),
      url,
      width: d.width ?? null,
      height: d.height ?? null,
      durationSec: d.durationSec ?? null,
      sizeBytes: BigInt(args.bytes.length),
    },
  });
  await logAudit({ orgId: args.orgId, userId: args.userId, action: "asset.upload", entity: "CreativeAsset", entityId: row.id, after: { name: row.name, kind: row.kind } });
  return { ok: true, asset: toView(row, new Map()) };
}

export async function renameAsset(orgId: string, userId: string, id: string, name: string): Promise<boolean> {
  const clean = name.trim().slice(0, 80);
  if (!clean) return false;
  const r = await db.creativeAsset.updateMany({ where: { id, orgId }, data: { name: clean } });
  if (r.count) await logAudit({ orgId, userId, action: "asset.rename", entity: "CreativeAsset", entityId: id, after: { name: clean } });
  return r.count > 0;
}

export type DeleteResult = { ok: true } | { ok: false; error: string; status: number };

/** Refuses when a saved draft still uses the asset. */
export async function deleteAsset(orgId: string, userId: string, id: string): Promise<DeleteResult> {
  const row = await db.creativeAsset.findFirst({ where: { id, orgId } });
  if (!row) return { ok: false, status: 404, error: "That file was not found." };
  const used = (await assetUsage(orgId)).get(id) ?? 0;
  if (used > 0) {
    return { ok: false, status: 409, error: `This file is used in ${used} saved campaign${used === 1 ? "" : "s"}. Remove it there first.` };
  }
  await db.creativeAsset.delete({ where: { id } });
  const key = keyFromUrl(row.url);
  if (key) await deleteObject(key).catch((e) => console.error("[assets] object delete failed", e instanceof Error ? e.message : e));
  await logAudit({ orgId, userId, action: "asset.delete", entity: "CreativeAsset", entityId: id, before: { name: row.name, kind: row.kind } });
  return { ok: true };
}
