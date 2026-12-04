import { z } from "zod";

export const dashboardWidgets = {
  kpis: { label: "At a glance", defaultSize: "full" },
  budget: { label: "Monthly performance budget", defaultSize: "full" },
  trend: { label: "Revenue & spend", defaultSize: "half" },
  channels: { label: "Channel performance", defaultSize: "half" },
  efficiency: { label: "Efficiency metrics", defaultSize: "half" },
  "custom-metrics": { label: "Custom metrics", defaultSize: "half" },
  classifications: { label: "Campaign spend categories", defaultSize: "full" },
  integrations: { label: "Connected platforms", defaultSize: "full" },
} as const satisfies Record<string, { label: string; defaultSize: WidgetSize }>;

export type WidgetSize = "full" | "half";
export type WidgetId = keyof typeof dashboardWidgets;
export const widgetIds = Object.keys(dashboardWidgets) as WidgetId[];

export type LayoutItem = { id: WidgetId; size: WidgetSize; hidden: boolean };

export const layoutSchema = z.object({
  widgets: z.array(z.object({
    id: z.string(),
    size: z.enum(["full", "half"]),
    hidden: z.boolean(),
  })).max(50),
});

export function defaultLayout(): LayoutItem[] {
  return widgetIds.map((id) => ({ id, size: dashboardWidgets[id].defaultSize, hidden: false }));
}

/** Applies a saved layout, dropping unknown/duplicate widgets and appending widgets added since it was saved. */
export function normalizeLayout(saved: unknown): LayoutItem[] {
  const parsed = layoutSchema.safeParse(saved);
  if (!parsed.success) return defaultLayout();
  const seen = new Set<WidgetId>();
  const items: LayoutItem[] = [];
  for (const item of parsed.data.widgets) {
    if (!(item.id in dashboardWidgets) || seen.has(item.id as WidgetId)) continue;
    seen.add(item.id as WidgetId);
    items.push({ id: item.id as WidgetId, size: item.size, hidden: item.hidden });
  }
  for (const item of defaultLayout()) if (!seen.has(item.id)) items.push(item);
  return items;
}

export function moveItem<T>(items: T[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
