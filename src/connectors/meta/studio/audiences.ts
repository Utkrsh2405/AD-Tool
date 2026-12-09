import { env } from "@/server/env";
import { formatNumberIndian } from "@/lib/format";
import { metaGet, metaGetAll, metaPost } from "../client";
import { buildUploadRequests, chunk, hashCustomerList as hash, newSessionId, MAX_ROWS_PER_REQUEST } from "./hash";
import { catalogRule, engagementRule, lookalikeName, lookalikeSpec, ratioFromPct, reachTier, websiteRule } from "./rules";
import { describeStudioError, toFriendly } from "./errors";
import type * as C from "@/lib/studio/meta-contract";

const act = (c: C.MetaCtx) => (c.adAccountId.startsWith("act_") ? c.adAccountId : `act_${c.adAccountId}`);
const FIELDS =
  "id,name,subtype,approximate_count_lower_bound,approximate_count_upper_bound,delivery_status,operation_status,time_created,retention_days,rule,product_set_id";
interface RawAud {
  id: string;
  name: string;
  subtype?: string;
  approximate_count_lower_bound?: number;
  approximate_count_upper_bound?: number;
  delivery_status?: { code?: number; description?: string };
  operation_status?: { code?: number; description?: string };
  time_created?: number | string;
  retention_days?: number | string;
  rule?: string | Record<string, unknown>;
  product_set_id?: string;
}
const sizeOf = (n?: number) => (typeof n === "number" && n >= 0 ? n : undefined);

function kindOf(a: RawAud): C.MetaAudienceListItem["kind"] {
  if (a.subtype === "LOOKALIKE") return "LOOKALIKE";
  if (a.subtype === "WEBSITE") return "WEBSITE";
  if (a.subtype === "ENGAGEMENT") return "ENGAGEMENT";
  if (a.subtype === "CUSTOM" || !a.subtype) {
    if (!a.rule) return "CUSTOMER_LIST";
    const r = typeof a.rule === "string" ? a.rule : JSON.stringify(a.rule);
    if (/"type"\s*:\s*"catalog"/.test(r) || a.product_set_id) return "CATALOG";
    if (/"type"\s*:\s*"pixel"/.test(r)) return "WEBSITE";
    return "ENGAGEMENT";
  }
  return "OTHER";
}
function statusText(a: RawAud): string {
  const op = a.operation_status?.code;
  if (op === 471) return "Flagged by Meta - cannot be used for ads";
  if (op === 450) return "Inactive (not used for 90 days)";
  const dc = a.delivery_status?.code;
  if (dc === 200) return "Ready to use";
  if (dc === 300) return "Still being built. Large audiences can take a few hours.";
  return a.delivery_status?.description ?? "Checking...";
}
function toItem(a: RawAud): C.MetaAudienceListItem {
  const dc = a.delivery_status?.code;
  return {
    externalId: a.id,
    name: a.name,
    kind: kindOf(a),
    subtype: a.subtype,
    sizeLower: sizeOf(a.approximate_count_lower_bound),
    sizeUpper: sizeOf(a.approximate_count_upper_bound),
    deliveryCode: dc,
    statusText: statusText(a),
    ready: dc === 200 && a.operation_status?.code !== 471,
    createdTime: a.time_created
      ? typeof a.time_created === "number"
        ? new Date(a.time_created * 1000).toISOString()
        : String(a.time_created)
      : undefined,
    retentionDays: a.retention_days !== undefined ? Number(a.retention_days) || undefined : undefined,
  };
}
const created = (a: Partial<RawAud> & { id: string }, name: string, status = "Created. Meta is building it."): C.MetaCreatedAudience => ({
  externalId: a.id,
  name,
  status,
  sizeLower: sizeOf(a.approximate_count_lower_bound),
  sizeUpper: sizeOf(a.approximate_count_upper_bound),
});

/** Idempotency: reuse an audience of this exact name if one already exists (safe retries after lost responses). */
async function findByName(ctx: C.MetaCtx, name: string): Promise<RawAud | undefined> {
  const all = await metaGetAll<RawAud>(ctx.connectionId, `/${act(ctx)}/customaudiences`, {
    fields: "id,name,subtype,approximate_count_lower_bound,approximate_count_upper_bound",
    limit: 200,
  });
  return all.find((a) => a.name === name);
}
async function createOrAdopt(ctx: C.MetaCtx, name: string, body: Record<string, string | number | boolean | undefined>): Promise<C.MetaCreatedAudience> {
  try {
    const hit = await findByName(ctx, name);
    if (hit) return created(hit, name, "Already existed - reused.");
    const r = await metaPost<{ id: string }>(ctx.connectionId, `/${act(ctx)}/customaudiences`, { name, ...body });
    return created(r, name);
  } catch (e) {
    throw toFriendly(e);
  }
}

export const hashCustomerList: C.MetaStudioApi["hashCustomerList"] = hash;

export const createCustomerListAudience: C.MetaStudioApi["createCustomerListAudience"] = (ctx, input) =>
  createOrAdopt(ctx, input.name, { description: input.description, subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY" });

export const uploadCustomerList: C.MetaStudioApi["uploadCustomerList"] = async (ctx, id, rows, opts) => {
  const b = hash(rows);
  const sessionId = opts?.sessionId ? Number(opts.sessionId) : newSessionId();
  const base = { audienceExternalId: id, rowsInvalid: b.rowsInvalid, sessionId: String(sessionId) };
  if (!b.data.length)
    return { ...base, rowsSent: 0, batches: 0, message: "None of the rows had a valid phone number or email, so nothing was uploaded." };
  const reqs = buildUploadRequests(b, sessionId, MAX_ROWS_PER_REQUEST, { startSeq: opts?.startSeq, last: opts?.last });
  let received = 0;
  let invalidEntries = 0;
  let done = 0;
  try {
    for (const r of reqs) {
      const res = await metaPost<{ num_received?: number; num_invalid_entries?: number }>(
        ctx.connectionId,
        `/${id}/${opts?.replace ? "usersreplace" : "users"}`,
        { session: JSON.stringify(r.session), payload: JSON.stringify(r.payload) },
      );
      received += res.num_received ?? 0;
      invalidEntries += res.num_invalid_entries ?? 0;
      done++;
    }
  } catch (e) {
    const d = describeStudioError(e);
    return {
      ...base,
      rowsSent: Math.min(done * MAX_ROWS_PER_REQUEST, b.data.length),
      batches: done,
      numReceived: received,
      numInvalidEntries: invalidEntries,
      termsNotAccepted: d.kind === "TERMS",
      failed: d.kind !== "TERMS",
      nextSeq: (opts?.startSeq ?? 1) + done,
      message: `${d.message} ${d.fix}`,
    };
  }
  return {
    ...base,
    rowsSent: b.data.length,
    batches: reqs.length,
    nextSeq: (opts?.startSeq ?? 1) + reqs.length,
    numReceived: received,
    numInvalidEntries: invalidEntries,
    message: `Uploaded ${formatNumberIndian(b.data.length)} people. Meta takes up to a few hours to match them.`,
  };
};

export const removeFromAudience: C.MetaStudioApi["removeFromAudience"] = async (ctx, id, rows) => {
  const b = hash(rows);
  if (!b.data.length) return { audienceExternalId: id, rowsRemoved: 0, message: "No valid rows to remove." };
  try {
    for (const part of chunk(b.data, MAX_ROWS_PER_REQUEST))
      await metaPost(ctx.connectionId, `/${id}/users`, { method: "delete", payload: JSON.stringify({ schema: b.schema, data: part }) });
  } catch (e) {
    throw toFriendly(e);
  }
  return { audienceExternalId: id, rowsRemoved: b.data.length };
};

export const createWebsiteAudience: C.MetaStudioApi["createWebsiteAudience"] = (ctx, i) =>
  createOrAdopt(ctx, i.name, { subtype: "WEBSITE", rule: JSON.stringify(websiteRule(i)), prefill: true, pixel_id: i.pixelId });
export const createEngagementAudience: C.MetaStudioApi["createEngagementAudience"] = (ctx, i) =>
  createOrAdopt(ctx, i.name, { subtype: "ENGAGEMENT", rule: JSON.stringify(engagementRule(i)), prefill: true });
export const createCatalogAudience: C.MetaStudioApi["createCatalogAudience"] = (ctx, i) =>
  createOrAdopt(ctx, i.name, { subtype: "CUSTOM", rule: JSON.stringify(catalogRule(i)), prefill: true, product_set_id: i.productSetId });

export const MIN_SEED = 100;
export const validateLookalikeSeed: C.MetaStudioApi["validateLookalikeSeed"] = async (ctx, id) => {
  try {
    const a = await metaGet<RawAud>(ctx.connectionId, `/${id}`, { fields: FIELDS });
    const lower = sizeOf(a.approximate_count_lower_bound);
    if (a.operation_status?.code === 471)
      return { ok: false, seedSize: lower, minRequired: MIN_SEED, message: "Meta flagged this audience, so it cannot be used as a source. Pick a broader list." };
    if (a.delivery_status?.code !== 200 && lower === undefined)
      return { ok: false, minRequired: MIN_SEED, message: "This audience is still being built. Try again in a few hours." };
    if ((lower ?? 0) < MIN_SEED)
      return {
        ok: false,
        seedSize: lower,
        minRequired: MIN_SEED,
        message: `Meta matched only ${lower ?? 0} people. A Lookalike needs at least ${MIN_SEED} (1,000 or more works best). Add more customers and try again.`,
      };
    return { ok: true, seedSize: lower, minRequired: MIN_SEED, message: `Good source: about ${formatNumberIndian(lower ?? 0)} matched people.` };
  } catch (e) {
    throw toFriendly(e);
  }
};

export const createLookalike: C.MetaStudioApi["createLookalike"] = async (ctx, input) => {
  if (input.country !== "IN") throw toFriendly(new Error("Lookalikes are limited to India for now."));
  const ratios = [...new Set(input.ratiosPct.map(Math.round))].filter((p) => p >= 1 && p <= 10);
  if (!ratios.length) throw toFriendly(new Error("Pick at least one size between 1% and 10%."));
  const seed = await validateLookalikeSeed(ctx, input.originAudienceId);
  if (!seed.ok) throw toFriendly(new Error(seed.message));
  const out: C.MetaCreatedAudience[] = [];
  for (const pct of ratios.sort((a, b) => a - b)) {
    const name = lookalikeName(input.namePattern, input.name, pct);
    out.push(
      await createOrAdopt(ctx, name, {
        subtype: "LOOKALIKE",
        origin_audience_id: input.originAudienceId,
        lookalike_spec: JSON.stringify(lookalikeSpec(ratioFromPct(pct), input.country, env().META_API_VERSION)),
      }),
    );
  }
  return out.map((a) => ({ ...a, status: "Meta is building this. Lookalikes can take a few hours." }));
};

export const listAudiences: C.MetaStudioApi["listAudiences"] = async (ctx) => {
  try {
    return (await metaGetAll<RawAud>(ctx.connectionId, `/${act(ctx)}/customaudiences`, { fields: FIELDS, limit: 200 })).map(toItem);
  } catch (e) {
    throw toFriendly(e);
  }
};
export const getAudienceStatus: C.MetaStudioApi["getAudienceStatus"] = async (ctx, id) => {
  try {
    const i = toItem(await metaGet<RawAud>(ctx.connectionId, `/${id}`, { fields: FIELDS }));
    return { externalId: id, ready: i.ready, deliveryCode: i.deliveryCode, statusText: i.statusText, sizeLower: i.sizeLower, sizeUpper: i.sizeUpper };
  } catch (e) {
    throw toFriendly(e);
  }
};
export const deleteAudience: C.MetaStudioApi["deleteAudience"] = async (ctx, id) => {
  try {
    await metaPost(ctx.connectionId, `/${id}`, { method: "delete" });
  } catch (e) {
    throw toFriendly(e);
  }
};

/* ------------------------------ targeting ------------------------------ */
interface RawTarget {
  id?: string;
  key?: string;
  name: string;
  type?: string;
  path?: string[];
  audience_size_upper_bound?: number;
  audience_size?: number;
  description?: string;
  country_code?: string;
}
export const searchTargeting: C.MetaStudioApi["searchTargeting"] = async (ctx, { type, q, limit = 15 }) => {
  try {
    const params: Record<string, string | number> = { q, limit };
    if (type === "interest") params.type = "adinterest";
    else if (type === "language") params.type = "adlocale";
    else if (type === "geo") Object.assign(params, { type: "adgeolocation", location_types: '["region","city"]', country_code: "IN" });
    else Object.assign(params, { type: "adTargetingCategory", class: type === "behavior" ? "behaviors" : "demographics" });
    const r = await metaGet<{ data?: RawTarget[] }>(ctx.connectionId, "/search", params);
    return (r.data ?? [])
      .map(
        (t): C.TargetingOption => ({
          id: String(t.key ?? t.id ?? ""),
          name: t.name,
          type: t.type ?? type,
          path: t.path,
          audienceSize: t.audience_size_upper_bound ?? t.audience_size,
          description: t.description,
          countryCode: t.country_code,
          geoType: type === "geo" && (t.type === "region" || t.type === "city" || t.type === "country" || t.type === "zip") ? t.type : undefined,
        }),
      )
      .filter((t) => t.id);
  } catch (e) {
    throw toFriendly(e);
  }
};

export const estimateReach: C.MetaStudioApi["estimateReach"] = async (ctx, targeting, goal) => {
  try {
    const r = await metaGet<{
      data?: { estimate_ready?: boolean; estimate_mau_lower_bound?: number; estimate_mau_upper_bound?: number; users_lower_bound?: number; users_upper_bound?: number }[];
    }>(ctx.connectionId, `/${act(ctx)}/delivery_estimate`, { targeting_spec: JSON.stringify(targeting), optimization_goal: goal ?? "REACH" });
    const e = r.data?.[0] ?? {};
    const lo = e.estimate_mau_lower_bound ?? e.users_lower_bound ?? 0;
    const hi = e.estimate_mau_upper_bound ?? e.users_upper_bound ?? 0;
    const tier = reachTier(lo, hi);
    const range = `${formatNumberIndian(lo)} - ${formatNumberIndian(hi)} people`;
    const label = tier === "TOO_NARROW" ? `${range} (too narrow - widen your audience)` : tier === "BROAD" ? `${range} (very broad)` : `${range} (good size)`;
    return { usersLower: lo, usersUpper: hi, ready: e.estimate_ready !== false, tier, label };
  } catch (e) {
    throw toFriendly(e);
  }
};

export const listSavedAudiences: C.MetaStudioApi["listSavedAudiences"] = async (ctx) => {
  try {
    const rows = await metaGetAll<{ id: string; name: string; targeting?: C.MetaTargetingSpec; approximate_count_lower_bound?: number; approximate_count_upper_bound?: number }>(
      ctx.connectionId,
      `/${act(ctx)}/saved_audiences`,
      { fields: "id,name,targeting,approximate_count_lower_bound,approximate_count_upper_bound", limit: 100 },
    );
    return rows.map((s) => ({
      externalId: s.id,
      name: s.name,
      targeting: s.targeting ?? {},
      sizeLower: sizeOf(s.approximate_count_lower_bound),
      sizeUpper: sizeOf(s.approximate_count_upper_bound),
    }));
  } catch (e) {
    throw toFriendly(e);
  }
};
export const createSavedAudience: C.MetaStudioApi["createSavedAudience"] = async (ctx, input) => {
  try {
    const existing = (await listSavedAudiences(ctx)).find((s) => s.name === input.name);
    if (existing) return existing;
    const r = await metaPost<{ id: string }>(ctx.connectionId, `/${act(ctx)}/saved_audiences`, { name: input.name, targeting: JSON.stringify(input.targeting) });
    return { externalId: r.id, name: input.name, targeting: input.targeting };
  } catch (e) {
    throw toFriendly(e);
  }
};
