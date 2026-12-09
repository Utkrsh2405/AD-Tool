/** Chart colours come from the theme tokens so they re-tint with light/dark and never diverge. */
export const PALETTE = ["hsl(var(--accent))", "hsl(var(--warning))", "hsl(var(--success))", "hsl(var(--danger))", "hsl(var(--muted))"] as const;
export const ACCENT = "hsl(var(--accent))";
export const MUTED = "hsl(var(--muted))";
export const GRID = "hsl(var(--border))";
export const CATEGORY_COLOR = { PERFORMANCE: PALETTE[0], BRANDING: PALETTE[1], RETENTION: PALETTE[2], UNCATEGORIZED: "hsl(var(--muted) / 0.6)" } as const;
export const CATEGORY_LABEL = { PERFORMANCE: "Performance", BRANDING: "Branding", RETENTION: "Retention", UNCATEGORIZED: "Uncategorised" } as const;
