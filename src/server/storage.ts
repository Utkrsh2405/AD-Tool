import { appOriginNoRequest } from "@/server/url";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Object storage. S3 (or any S3-compatible service) when S3_BUCKET is set, else local ./.data/uploads.
 * Stored `url` values are always "/api/assets/<key>" (our own route), never a raw bucket URL.
 */
const LOCAL_ROOT = path.resolve(process.cwd(), ".data", "uploads");
export const ASSET_URL_PREFIX = "/api/assets/";

function s3Config() {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) return null;
  return {
    bucket,
    client: new S3Client({
      region: process.env.S3_REGION || "auto",
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
      credentials:
        process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
          ? { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY }
          : undefined,
    }),
  };
}

/** Rejects traversal, absolute paths, backslashes and odd characters. */
export function assertSafeKey(key: string): string {
  if (
    !key ||
    key.length > 300 ||
    key.startsWith("/") ||
    key.includes("\\") ||
    key.includes("\0") ||
    key.split("/").some((p) => p === "" || p === "." || p === "..") ||
    !/^[A-Za-z0-9._\-/]+$/.test(key)
  ) {
    throw new Error("Invalid storage key");
  }
  return key;
}

function localPath(key: string): string {
  const p = path.resolve(LOCAL_ROOT, assertSafeKey(key));
  if (!p.startsWith(LOCAL_ROOT + path.sep)) throw new Error("Invalid storage key");
  return p;
}

export function keyFromUrl(url: string): string | null {
  return url.startsWith(ASSET_URL_PREFIX) ? decodeURIComponent(url.slice(ASSET_URL_PREFIX.length)) : null;
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<{ url: string }> {
  assertSafeKey(key);
  const s3 = s3Config();
  if (s3) {
    await s3.client.send(new PutObjectCommand({ Bucket: s3.bucket, Key: key, Body: body, ContentType: contentType }));
  } else {
    const p = localPath(key);
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, body);
  }
  return { url: `${ASSET_URL_PREFIX}${key}` };
}

export async function deleteObject(key: string): Promise<void> {
  assertSafeKey(key);
  const s3 = s3Config();
  if (s3) await s3.client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: key }));
  else await rm(localPath(key), { force: true });
}

export interface ObjectStream {
  stream: ReadableStream<Uint8Array>;
  contentType?: string;
  /** Bytes in `stream` (the range length when a range was requested). */
  length?: number;
  /** Total object size. */
  size?: number;
  range?: { start: number; end: number };
  /** The requested range starts beyond the end of the object (answer 416). */
  outOfRange?: boolean;
}

/** Returns null when the object does not exist. Optional byte range (inclusive end). */
export async function getObjectStream(
  key: string,
  range?: { start: number; end?: number },
): Promise<ObjectStream | null> {
  assertSafeKey(key);
  const s3 = s3Config();
  if (s3) {
    try {
      const r = await s3.client.send(
        new GetObjectCommand({
          Bucket: s3.bucket,
          Key: key,
          Range: range ? `bytes=${range.start}-${range.end ?? ""}` : undefined,
        }),
      );
      if (!r.Body) return null;
      const total = r.ContentRange ? Number(r.ContentRange.split("/")[1]) : r.ContentLength;
      return {
        stream: r.Body.transformToWebStream(),
        contentType: r.ContentType,
        length: r.ContentLength,
        size: total,
        range: range ? { start: range.start, end: range.start + (r.ContentLength ?? 1) - 1 } : undefined,
      };
    } catch (e) {
      if ((e as { name?: string }).name === "NoSuchKey") return null;
      throw e;
    }
  }
  const p = localPath(key);
  let st;
  try {
    st = await stat(p);
  } catch {
    return null;
  }
  const start = range?.start ?? 0;
  const empty = () => new ReadableStream<Uint8Array>({ start: (c) => c.close() });
  if (st.size === 0) return { stream: empty(), length: 0, size: 0 };
  if (start >= st.size) return { stream: empty(), length: 0, size: st.size, outOfRange: true };
  const end = Math.min(range?.end ?? st.size - 1, st.size - 1);
  if (start > end) return null;
  const node = createReadStream(p, range ? { start, end } : undefined);
  return {
    stream: Readable.toWeb(node) as unknown as ReadableStream<Uint8Array>,
    length: end - start + 1,
    size: st.size,
    range: range ? { start, end } : undefined,
  };
}

/** Reads a whole object into memory (writers upload media bytes to the ad platforms). */
export async function getObjectBuffer(key: string): Promise<Buffer | null> {
  const o = await getObjectStream(key);
  if (!o) return null;
  return Buffer.from(await new Response(o.stream).arrayBuffer());
}

/** Short-lived S3 presigned URL when S3 is configured; otherwise a signed app URL. */
export async function getSignedReadUrl(key: string, ttlSec = 3600): Promise<string> {
  assertSafeKey(key);
  const s3 = s3Config();
  if (s3) return getSignedUrl(s3.client, new GetObjectCommand({ Bucket: s3.bucket, Key: key }), { expiresIn: ttlSec });
  return signedAppUrl(key, ttlSec);
}

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET is required to sign asset links");
  return s;
}

function sign(key: string, exp: number): string {
  return createHmac("sha256", secret()).update(`asset:${key}:${exp}`).digest("base64url");
}

/** Absolute URL to our own asset route carrying an HMAC token (no session needed). */
export async function signedAppUrl(key: string, ttlSec = 3600): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const base = await appOriginNoRequest();
  const enc = key.split("/").map(encodeURIComponent).join("/");
  return `${base}${ASSET_URL_PREFIX}${enc}?exp=${exp}&token=${sign(key, exp)}`;
}

export function verifyAssetToken(key: string, exp: string | null, token: string | null): boolean {
  if (!exp || !token) return false;
  const e = Number(exp);
  if (!Number.isFinite(e) || e < Date.now() / 1000) return false;
  const want = Buffer.from(sign(key, e));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}
