import { createHash } from "node:crypto";
import type { CustomerListRow, HashedCustomerBatch, MetaCustomerSchemaKey } from "@/lib/studio/meta-contract";

/** Pure normalise + hash for Meta customer lists. No network, no logging of values. */
export const MAX_ROWS_PER_REQUEST = 10_000;
export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

const ORDER: MetaCustomerSchemaKey[] = ["EMAIL", "PHONE", "FN", "LN", "CT", "ST", "ZIP", "COUNTRY", "GEN", "DOBY", "DOBM", "DOBD", "EXTERN_ID", "MADID"];
const UNHASHED = new Set<MetaCustomerSchemaKey>(["EXTERN_ID", "MADID"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(v: string): string | null {
  const e = v.trim().toLowerCase();
  return EMAIL_RE.test(e) ? e : null;
}
/** India: 10-digit mobile (6-9 start), optional 0 / 91 / +91 prefix -> 91XXXXXXXXXX. Other country codes (11-15 digits) pass through. */
export function normalizeIndiaPhone(v: string): string | null {
  let d = v.replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10 && /^[6-9]/.test(d)) return "91" + d;
  if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d.slice(2))) return d;
  if (d.length === 13 && d.startsWith("91") && d[2] === "0" && /^[6-9]/.test(d.slice(3))) return "91" + d.slice(3);
  if (d.length >= 11 && d.length <= 15 && !d.startsWith("91")) return d; // foreign number with country code
  return null;
}
const lettersOnly = (v: string, keepSpace: boolean) =>
  v.trim().toLowerCase().normalize("NFC").replace(keepSpace ? /[^\p{L}\p{M} ]/gu : /[^\p{L}\p{M}]/gu, "").replace(/\s+/g, keepSpace ? " " : "").trim();

export function normalizeValue(key: MetaCustomerSchemaKey, raw: string | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const v = String(raw).trim();
  if (!v) return null;
  switch (key) {
    case "EMAIL": return normalizeEmail(v);
    case "PHONE": return normalizeIndiaPhone(v);
    case "FN": case "LN": return lettersOnly(v, true) || null;
    case "CT": case "ST": return lettersOnly(v, false) || null;
    case "ZIP": { const z = v.toLowerCase().replace(/[\s-]/g, ""); return z || null; }
    case "COUNTRY": {
      const c = v.toLowerCase();
      if (c === "india" || c === "ind") return "in";
      return /^[a-z]{2}$/.test(c) ? c : null;
    }
    case "GEN": {
      const g = v.toLowerCase();
      if (g === "m" || g === "male") return "m";
      if (g === "f" || g === "female") return "f";
      return null;
    }
    case "DOBY": return /^\d{4}$/.test(v) && +v > 1900 && +v <= new Date().getFullYear() ? v : null;
    case "DOBM": { const n = +v; return /^\d{1,2}$/.test(v) && n >= 1 && n <= 12 ? String(n).padStart(2, "0") : null; }
    case "DOBD": { const n = +v; return /^\d{1,2}$/.test(v) && n >= 1 && n <= 31 ? String(n).padStart(2, "0") : null; }
    case "EXTERN_ID": return v;
    case "MADID": return v.toLowerCase();
  }
}

const IDENTIFIERS: MetaCustomerSchemaKey[] = ["EMAIL", "PHONE", "EXTERN_ID", "MADID"];

export function hashCustomerList(rows: CustomerListRow[]): HashedCustomerBatch & { rowsDuplicate: number } {
  const reasons = new Map<string, number>();
  const bump = (r: string, n = 1) => reasons.set(r, (reasons.get(r) ?? 0) + n);
  const kept: Partial<Record<MetaCustomerSchemaKey, string>>[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  let dupes = 0;
  let badPhones = 0;
  let badEmails = 0;
  for (const row of rows) {
    const n: Partial<Record<MetaCustomerSchemaKey, string>> = {};
    for (const k of ORDER) {
      const raw = row[k];
      const val = normalizeValue(k, raw);
      if (val) n[k] = val;
      else if (raw && String(raw).trim()) {
        if (k === "PHONE") badPhones++;
        if (k === "EMAIL") badEmails++;
      }
    }
    if (!IDENTIFIERS.some((k) => n[k])) { invalid++; bump("rows had no valid phone number or email"); continue; }
    const sig = ORDER.map((k) => n[k] ?? "").join("\u0001");
    if (seen.has(sig)) { dupes++; continue; }
    seen.add(sig);
    kept.push(n);
  }
  if (badPhones) bump("phone numbers were not valid and were left out (rows kept if they had another identifier)", badPhones);
  if (badEmails) bump("email addresses were not valid and were left out (rows kept if they had another identifier)", badEmails);
  const schema = ORDER.filter((k) => kept.some((r) => r[k]));
  const data = kept.map((r) => schema.map((k) => (r[k] ? (UNHASHED.has(k) ? r[k]! : sha256(r[k]!)) : "")));
  return {
    schema,
    data,
    rowsTotal: rows.length,
    rowsInvalid: invalid,
    rowsDuplicate: dupes,
    invalidReasons: [...reasons].map(([reason, count]) => ({ reason: `${count} ${reason}`.replace(/^(\d+) \1 /, "$1 "), count })),
  };
}

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export interface UploadRequest { session: { session_id: number; batch_seq: number; last_batch_flag: boolean; estimated_num_total: number }; payload: { schema: MetaCustomerSchemaKey[]; data: string[][] } }
/** Splits into <=10,000-row requests with a session object (batch_seq from 1, last_batch_flag on the final one). */
export function buildUploadRequests(b: HashedCustomerBatch, sessionId: number, batchSize = MAX_ROWS_PER_REQUEST, opts: { startSeq?: number; last?: boolean } = {}): UploadRequest[] {
  const size = Math.min(Math.max(1, batchSize), MAX_ROWS_PER_REQUEST);
  const parts = chunk(b.data, size);
  return parts.map((data, i) => ({
    session: { session_id: sessionId, batch_seq: (opts.startSeq ?? 1) + i, last_batch_flag: (opts.last ?? true) && i === parts.length - 1, estimated_num_total: b.data.length },
    payload: { schema: b.schema, data },
  }));
}
export const newSessionId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);
