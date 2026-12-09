export const TAG_COLOURS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#64748b"] as const;
export const HEX = /^#[0-9a-fA-F]{6}$/;

export interface AutoTagRule { id: string; tagId: string; nameContains: string }

export function matchesName(name: string, needle: string): boolean {
  const n = needle.trim().toLowerCase();
  return n.length > 0 && name.toLowerCase().includes(n);
}

/** Campaigns that match the rule and do not already carry the tag. */
export function autoTagPreview<T extends { id: string; name: string; tagIds: string[] }>(rule: { tagId: string; nameContains: string }, campaigns: T[]): T[] {
  return campaigns.filter((c) => matchesName(c.name, rule.nameContains) && !c.tagIds.includes(rule.tagId));
}
