import { createHash } from "node:crypto";
import type { CustomerMatchHashedRow } from "@/lib/studio/google-contract";
import { normaliseEmail, normalisePhoneE164 } from "./pure";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Normalise + SHA-256 in memory only. Rows without a usable email or phone are counted invalid. */
export function hashCustomerRows(rows: { email?: string; phone?: string }[]): { hashed: CustomerMatchHashedRow[]; invalid: number; duplicates: number } {
  const seen = new Set<string>();
  const hashed: CustomerMatchHashedRow[] = [];
  let invalid = 0;
  let duplicates = 0;
  for (const r of rows) {
    const email = r.email ? normaliseEmail(r.email) : null;
    const phone = r.phone ? normalisePhoneE164(r.phone) : null;
    if (!email && !phone) { invalid++; continue; }
    const he = email ? sha(email) : undefined;
    const hp = phone ? sha(phone) : undefined;
    const key = `${he ?? ""}|${hp ?? ""}`;
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    hashed.push({ ...(he ? { hashedEmail: he } : {}), ...(hp ? { hashedPhone: hp } : {}) });
  }
  return { hashed, invalid, duplicates };
}
