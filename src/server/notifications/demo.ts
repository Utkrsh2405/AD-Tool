import { db } from "@/server/db";
import { orgHasDemoData } from "@/server/demo/guard";
import type { NotificationInput } from "./pure";

type Seed = Omit<NotificationInput, "orgId"> & { dedupeKey: string; hoursAgo: number };

/** Sample notifications, seeded for demo orgs only. Plain English. */
export const DEMO_NOTIFICATIONS: Seed[] = [
  { type: "ALERT", entityType: "CAMPAIGN", title: "Diwali Sale is spending fast", body: "It has used 85% of the day budget by 2 pm. Consider raising the cap or pausing it.", dedupeKey: "demo:budget-fast", hoursAgo: 2 },
  { type: "ALERT", entityType: "ACCOUNT", title: "Meta needs you to sign in again", body: "Reconnect your Meta account so we can keep your numbers fresh.", dedupeKey: "demo:meta-reauth", hoursAgo: 5 },
  { type: "WARNING", entityType: "CATALOG", title: "12 products are out of stock but still in ads", body: "Remove them from your product sets to stop wasting spend.", dedupeKey: "demo:oos-in-ads", hoursAgo: 9 },
  { type: "WARNING", entityType: "CREATIVE", title: "One ad image may look stretched", body: "The 4:5 image in Winter Kurtas is smaller than Meta recommends.", dedupeKey: "demo:creative-size", hoursAgo: 20 },
  { type: "WARNING", entityType: "BILLING", title: "Google Ads balance is running low", body: "About 3 days of spend left at the current pace.", dedupeKey: "demo:billing-low", hoursAgo: 26 },
  { type: "ACTIVITY", entityType: "CAMPAIGN", title: "A rule paused Retargeting - Cart", body: "ROAS stayed under 1.5 for 3 days, so your rule paused it.", dedupeKey: "demo:rule-paused", hoursAgo: 30 },
  { type: "ACTIVITY", entityType: "ADSET", title: "Budget raised by 10% on Lookalike 1%", body: "Your scale-up rule found ROAS above 4 for 3 days.", dedupeKey: "demo:budget-up", hoursAgo: 48 },
  { type: "ACTIVITY", entityType: "CATALOG", title: "Product catalog synced", body: "120 products and 4,900 orders are up to date.", dedupeKey: "demo:catalog-sync", hoursAgo: 52 },
  { type: "USER_ACTIVITY", entityType: "CAMPAIGN", title: "You launched Winter Kurtas - Prospecting", body: "It started paused, as always, until you confirmed.", dedupeKey: "demo:user-launch", hoursAgo: 72 },
  { type: "USER_ACTIVITY", entityType: "AD", title: "You approved a pending change", body: "The budget change for Brand Search was applied after your approval.", dedupeKey: "demo:user-approve", hoursAgo: 96 },
];

/** Lazily seeds sample notifications for demo orgs. Cheap no-op for real orgs and already-seeded demo orgs. */
export async function ensureDemoNotifications(orgId: string): Promise<void> {
  try {
    if (!(await orgHasDemoData(orgId))) return;
    if ((await db.notification.count({ where: { orgId, dedupeKey: { startsWith: "demo:" } } })) > 0) return;
    const now = Date.now();
    await db.notification.createMany({
      skipDuplicates: true,
      data: DEMO_NOTIFICATIONS.map((s) => ({
        orgId, type: s.type, entityType: s.entityType, title: s.title, body: s.body ?? "", dedupeKey: s.dedupeKey,
        createdAt: new Date(now - s.hoursAgo * 3600_000),
        readAt: s.hoursAgo > 40 ? new Date(now - (s.hoursAgo - 20) * 3600_000) : null,
      })),
    });
  } catch { /* never block the page */ }
}
