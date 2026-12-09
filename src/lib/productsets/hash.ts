import { createHash } from "node:crypto";

/** Stable sha256 of the sorted, de-duplicated ids. Server-only (node:crypto). */
export function hashIds(ids: string[]): string {
  const sorted = Array.from(new Set(ids)).sort();
  return createHash("sha256").update(sorted.join("\n")).digest("hex");
}
