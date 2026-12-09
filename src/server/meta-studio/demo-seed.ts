import type { Prisma } from "@prisma/client";
import { db } from "./db";
import type { OrgContext } from "../session";
import { EMPTY_FORM } from "./targeting-spec";
import { buildTargeting } from "./targeting-spec";
import { fakeExternalId, simLookalikeSize } from "./sim";
import type { SavedAudienceForm, StudioAccount } from "./types";

const json = (v: unknown) => v as Prisma.InputJsonValue;
const ago = (ms: number) => new Date(Date.now() - ms);
const DAY = 86_400_000;

/**
 * Lazily gives a demo account a realistic studio: a few simulated audiences, lookalikes, saved audiences and
 * product pushes. Runs once per demo connection (when no audience exists yet). Never touches a platform.
 */
export async function ensureDemoStudio(org: OrgContext, acct: StudioAccount): Promise<void> {
  if (!acct.demo) return;
  const existing = await db.audienceDef.count({ where: { orgId: org.orgId, platform: "META", connectionId: acct.connectionId } });
  if (existing > 0) return;
  const base = { orgId: org.orgId, platform: "META" as const, connectionId: acct.connectionId, adAccountId: acct.externalId, simulated: true, createdByUserId: org.userId };

  const repeat = await db.audienceDef.create({ data: { ...base, externalId: fakeExternalId("aud"), name: "Repeat buyers (last 12 months)", kind: "CUSTOMER_LIST", spec: json({ source: "SEGMENT", filters: { repeatBuyers: true } }), sizeEstimate: 18_400, status: "READY", createdAt: ago(20 * DAY) } });
  await db.audienceDef.create({ data: { ...base, externalId: fakeExternalId("aud"), name: "Website visitors, 30 days", kind: "WEBSITE", spec: json({ rule: { type: "ALL_VISITORS" }, retentionDays: 30 }), sizeEstimate: 42_600, status: "READY", createdAt: ago(14 * DAY) } });
  await db.audienceDef.create({ data: { ...base, externalId: fakeExternalId("aud"), name: "Added to cart, not bought (14 days)", kind: "WEBSITE", spec: json({ rule: { type: "EVENT", eventName: "AddToCart" }, excludeEvent: { eventName: "Purchase" }, retentionDays: 14 }), sizeEstimate: 3_150, status: "READY", createdAt: ago(9 * DAY) } });
  await db.audienceDef.create({ data: { ...base, externalId: fakeExternalId("aud"), name: "Instagram engagers, 90 days", kind: "ENGAGEMENT", spec: json({ source: { type: "INSTAGRAM", event: "ANYONE" }, retentionDays: 90 }), sizeEstimate: 27_900, status: "READY", createdAt: ago(7 * DAY) } });
  await db.audienceDef.create({ data: { ...base, externalId: fakeExternalId("aud"), name: "Repeat buyers - Lookalike 1%", kind: "LOOKALIKE", spec: json({ ratioPct: 1, country: "IN" }), sourceAudienceId: repeat.id, sizeEstimate: simLookalikeSize(1), status: "READY", createdAt: ago(6 * DAY) } });
  await db.audienceDef.create({ data: { ...base, externalId: fakeExternalId("aud"), name: "Repeat buyers - Lookalike 3%", kind: "LOOKALIKE", spec: json({ ratioPct: 3, country: "IN" }), sourceAudienceId: repeat.id, sizeEstimate: simLookalikeSize(3), status: "READY", createdAt: ago(6 * DAY) } });

  const saved: [string, Partial<SavedAudienceForm>][] = [
    ["Metro women 25 to 40", { ageMin: 25, ageMax: 40, genders: "female", cities: [{ key: "2001", name: "Mumbai" }, { key: "2002", name: "Bengaluru" }, { key: "2003", name: "New Delhi" }], interests: [{ id: "6003107902433", name: "Fashion" }] }],
    ["Skincare fans, all India", { ageMin: 21, ageMax: 45, interests: [{ id: "6003277229371", name: "Skin care" }, { id: "6003397425735", name: "Ayurveda" }] }],
  ];
  for (const [name, f] of saved) {
    const form: SavedAudienceForm = { ...EMPTY_FORM, ...f };
    await db.audienceDef.create({ data: { ...base, externalId: fakeExternalId("sav"), name, kind: "SAVED", spec: json({ form, targeting: buildTargeting(form) }), sizeEstimate: 9_200_000, status: "READY", createdAt: ago(3 * DAY) } });
  }

  const catalog = await db.catalog.findFirst({ where: { connectionId: acct.connectionId, platform: "META" }, orderBy: { isPrimary: "desc" } });
  const products = await db.product.findMany({ where: { store: { orgId: org.orgId }, status: "ACTIVE" }, select: { id: true }, take: 40 });
  if (catalog && products.length > 0) {
    const ids = products.map((p) => p.id);
    await db.productPushRun.create({ data: { orgId: org.orgId, platform: "META", connectionId: acct.connectionId, catalogId: catalog.id, productIds: json(ids), status: "DONE", handles: json(["demo-handle-1"]), simulated: true, createdByUserId: org.userId, createdAt: ago(2 * DAY), result: json({ mode: "CREATE", total: ids.length, sent: ids.length, failed: 0, errors: [] }) } });
    await db.productPushRun.create({ data: { orgId: org.orgId, platform: "META", connectionId: acct.connectionId, catalogId: catalog.id, productIds: json(ids.slice(0, 12)), status: "DONE", handles: json(["demo-handle-2"]), simulated: true, createdByUserId: org.userId, createdAt: ago(8 * 3_600_000), result: json({ mode: "UPDATE", total: 12, sent: 10, failed: 2, errors: [{ retailerId: "shopify_demo_1", message: "Image link could not be opened" }, { retailerId: "shopify_demo_2", message: "Price is missing" }] }) } });
  }
}
