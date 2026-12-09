import { db } from "@/server/db";
import { hashIds } from "@/lib/productsets/hash";
import { markConnection } from "@/server/connections/store";
import { RateLimitError } from "@/lib/rate-limit";
import { AuthError, MetaApiError, metaGet, metaGetAll, metaPost } from "@/connectors/meta/client";
import { syncCatalogItemMap } from "@/connectors/meta/catalog";
import { loadExcludedIds } from "./push-overrides";

/** Meta caps a product set `filter` at 500 KiB; stay well below it, else use the custom_label strategy. */
const MAX_FILTER_BYTES = 400_000;
/** items_batch allows 5,000 requests per call; Meta recommends < 3,000. */
const BATCH = 2_000;
const NO_MATCH_ID = "adpilot_no_matching_items";
const DEFAULT_LABEL_SLOT = "custom_label_4";

type Strategy = "retailer_id" | "custom_label";
interface MetaConfig {
  metaStrategy?: Strategy;
  metaLabelSlot?: string;
}
interface MetaSet {
  id: string;
  name?: string;
  filter?: unknown;
}

const setName = (n: string) => `AdPilot - ${n}`.slice(0, 200);
const labelValue = (setId: string) => `ap_${setId.slice(-10)}`;

async function itemsBatch(connId: string, catalogExtId: string, requests: object[]) {
  for (let i = 0; i < requests.length; i += BATCH) {
    await metaPost(connId, `/${catalogExtId}/items_batch`, {
      item_type: "PRODUCT_ITEM",
      allow_upsert: false, // never create catalog items
      requests: JSON.stringify(requests.slice(i, i + BATCH)),
    });
  }
}

/** custom_label strategy: label members, clear the label from items that left the set. */
async function applyLabels(connId: string, catalogExt: string, slot: string, value: string, retailerIds: string[]) {
  const current = await metaGetAll<{ retailer_id?: string }>(connId, `/${catalogExt}/products`, {
    fields: "retailer_id",
    filter: JSON.stringify({ [slot]: { eq: value } }),
  });
  const want = new Set(retailerIds);
  const stale = current.map((c) => c.retailer_id).filter((r): r is string => !!r && !want.has(r));
  const reqs = [
    ...retailerIds.map((r) => ({ method: "UPDATE", data: { id: r, [slot]: value } })),
    ...stale.map((r) => ({ method: "UPDATE", data: { id: r, [slot]: "" } })),
  ];
  await itemsBatch(connId, catalogExt, reqs);
}

async function upsertSet(
  connId: string,
  catalogExt: string,
  existingId: string | null,
  name: string,
  filter: string,
): Promise<string> {
  const body = { name, filter };
  const create = async (): Promise<string> => {
    try {
      return (await metaPost<{ id: string }>(connId, `/${catalogExt}/product_sets`, body)).id;
    } catch (e) {
      // 10803: a set with identical filters exists. Adopt it.
      if (e instanceof MetaApiError && e.code === 10803) {
        const sets = await metaGetAll<MetaSet>(connId, `/${catalogExt}/product_sets`, { fields: "id,name,filter" });
        const hit = sets.find((s) => JSON.stringify(s.filter) === filter) ?? sets.find((s) => s.name === name);
        if (hit) {
          await metaPost(connId, `/${hit.id}`, body).catch(() => undefined);
          return hit.id;
        }
      }
      throw e;
    }
  };

  let id = existingId;
  if (!id) {
    const sets = await metaGetAll<MetaSet>(connId, `/${catalogExt}/product_sets`, { fields: "id,name" });
    id = sets.find((s) => s.name === name)?.id ?? null; // same name already exists: update, never duplicate
  }
  if (!id) return create();
  try {
    await metaPost(connId, `/${id}`, body);
    return id;
  } catch (e) {
    if (e instanceof MetaApiError && e.code === 100) {
      // Set may have been deleted in Commerce Manager: confirm, then recreate.
      const alive = await metaGet(connId, `/${id}`, { fields: "id" }).then(
        () => true,
        () => false,
      );
      if (!alive) return create();
    }
    if (e instanceof MetaApiError && e.code === 10803) return id; // identical filter already stored
    throw e;
  }
}

export async function pushSetToMeta(syncId: string): Promise<{ pushed: number; skipped: boolean; unmatched: number }> {
  const sync = await db.productSetSync.findUniqueOrThrow({
    where: { id: syncId },
    include: { productSet: true, catalog: { include: { connection: { select: { id: true } } } } },
  });
  const { productSet: set, catalog } = sync;
  if (catalog.platform !== "META") throw new Error("Not a Meta catalog");
  if (set.status === "PAUSED") return { pushed: 0, skipped: true, unmatched: 0 }; // paused: leave as-is
  const connId = catalog.connection.id;
  const cfg = (catalog.config ?? {}) as MetaConfig;

  const members = await db.productSetMember.findMany({ where: { productSetId: set.id }, select: { productId: true } });
  // Catalog Manager "exclude from ads" overrides drop products from the set; the stop-loss set keeps its members (its job is hiding them).
  const excluded = set.isSystemStoploss ? new Set<string>() : await loadExcludedIds(set.orgId, members.map((m) => m.productId), "META");
  const memberIds = members.map((m) => m.productId).filter((id) => !excluded.has(id));

  try {
    if (!catalog.lastItemSyncAt) await syncCatalogItemMap(catalog.id);
    const rows = await db.catalogItemMap.findMany({
      where: { catalogId: catalog.id, productId: { in: memberIds } },
      select: { retailerId: true, productId: true },
    });
    const retailerIds = [...new Set(rows.map((r) => r.retailerId))];
    const matchedProducts = new Set(rows.map((r) => r.productId));
    const unmatched = memberIds.filter((id) => !matchedProducts.has(id)).length;

    // Never wipe a live set: members exist but none could be mapped to Meta items.
    if (memberIds.length > 0 && retailerIds.length === 0) {
      throw new Error(
        "None of this set's products could be matched to items in your Meta catalog yet, so the set was left untouched. Check that your Shopify Facebook & Instagram channel has filled the catalog, then retry.",
      );
    }
    // Refuse a sudden big drop unless the previous push failed (retry = explicit go-ahead).
    if (sync.lastStatus === "SUCCESS" && sync.pushedCount > 20 && retailerIds.length < sync.pushedCount * 0.3) {
      throw new Error(
        `This push would shrink the Meta set from ${sync.pushedCount} to ${retailerIds.length} items, which looks wrong, so it was held back. Run "Push now" again to confirm.`,
      );
    }

    let strategy: Strategy = cfg.metaStrategy ?? "retailer_id";
    let filter = JSON.stringify({ retailer_id: { is_any: retailerIds.length ? retailerIds : [NO_MATCH_ID] } });
    if (strategy === "retailer_id" && Buffer.byteLength(filter) > MAX_FILTER_BYTES) strategy = "custom_label";
    const slot = cfg.metaLabelSlot ?? DEFAULT_LABEL_SLOT;
    const value = labelValue(set.id);
    const hash = hashIds([...retailerIds, `#${strategy}:${slot}:${value}`]);
    if (sync.memberHash === hash && sync.lastStatus === "SUCCESS" && sync.externalSetId) {
      return { pushed: 0, skipped: true, unmatched };
    }
    if (strategy === "custom_label") {
      // One label slot is shared by all sets in this catalog, so overlapping sets would overwrite each other.
      const clash = await db.productSetMember.findFirst({
        where: {
          productId: { in: memberIds },
          productSetId: { not: set.id },
          productSet: { status: { not: "DRAFT" }, syncs: { some: { catalogId: catalog.id, externalSetId: { not: null } } } },
        },
        select: { productSetId: true },
      });
      if (clash) {
        throw new Error("Another set sent to this Meta catalog shares products with this one, and the label-based method can only tag a product for one set. Make the sets not overlap, or use the default method.");
      }
      await applyLabels(connId, catalog.externalId, slot, value, retailerIds);
      filter = JSON.stringify({ [slot]: { eq: value } });
    }

    const externalSetId = await upsertSet(connId, catalog.externalId, sync.externalSetId, setName(set.name), filter);
    await db.productSetSync.update({
      where: { id: sync.id },
      data: {
        externalSetId,
        memberHash: hash,
        pushedCount: retailerIds.length,
        lastPushedAt: new Date(),
        lastStatus: "SUCCESS",
        lastError: null,
      },
    });
    return { pushed: retailerIds.length, skipped: false, unmatched };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof AuthError) await markConnection(connId, "NEEDS_REAUTH", msg);
    await db.productSetSync.update({
      where: { id: sync.id },
      data: { lastStatus: e instanceof RateLimitError ? "RATE_LIMITED" : "FAILED", lastError: msg.slice(0, 1000) },
    });
    throw e;
  }
}

/** Removes the set from Meta (and clears our custom labels if that strategy was used). Idempotent. */
export async function deleteMetaSet(syncId: string): Promise<void> {
  const sync = await db.productSetSync.findUnique({
    where: { id: syncId },
    include: { catalog: { include: { connection: { select: { id: true } } } } },
  });
  if (!sync || sync.catalog.platform !== "META") return;
  const connId = sync.catalog.connection.id;
  const cfg = (sync.catalog.config ?? {}) as MetaConfig;
  if (cfg.metaStrategy === "custom_label") {
    try {
      await applyLabels(connId, sync.catalog.externalId, cfg.metaLabelSlot ?? DEFAULT_LABEL_SLOT, labelValue(sync.productSetId), []);
    } catch (e) {
      if (e instanceof AuthError) await markConnection(connId, "NEEDS_REAUTH", e.message);
      if (!(e instanceof MetaApiError && e.code === 100)) throw e; // label clearing is best effort for missing items
    }
  }
  if (!sync.externalSetId) return;
  try {
    // Graph API accepts method=delete on POST. Sets used by live ads fail deletion by design (no override).
    await metaPost(connId, `/${sync.externalSetId}`, { method: "delete" });
  } catch (e) {
    if (e instanceof MetaApiError && e.code === 100) return; // already gone
    if (e instanceof AuthError) await markConnection(connId, "NEEDS_REAUTH", e.message);
    throw e;
  }
}
