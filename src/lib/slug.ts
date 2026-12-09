/** Metric-key slug from a display name: lowercase snake_case, starts with a letter, max 40 chars. */
export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!s) return "";
  return (/^[a-z]/.test(s) ? s : `m_${s}`).slice(0, 40).replace(/_+$/, "");
}
