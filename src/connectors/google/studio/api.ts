/** Google Ads Studio REST implementations (Google Ads API; no developer token needed). */
import type {
  CustomerMatchHashedRow, CustomerMatchUploadResult, GeoSuggestion, GoogleCreatedList, GoogleCtx, GoogleStudioApi,
  GoogleUserListItem, KeywordIdea, SearchCampaignAdvancedSpec, SearchPreviewResult, SharedListResult, SharedNegativeListInput,
  WebsiteVisitorsListInput,
} from "@/lib/studio/google-contract";
import { fromMicros, toMicros } from "@/lib/campaigns/money";
import { digits, googleAdsMutateBatch, googleAdsPost, googleAdsSearch, googleAdsValidateBatch, num, pick, str, type GoogleRow } from "../client";
import { UnsupportedError } from "../write-errors";
import { buildAdvancedSearchOperations, countOperations } from "./search-builder";
import { checkRsaLimits, customerMatchOperations, dedupeKeywords, estimateAdStrength, partitionHashedRows } from "./helpers";
import { guard } from "./errors";

const login = (ctx: GoogleCtx) => ({ loginCustomerId: ctx.loginCustomerId });
const cust = (ctx: GoogleCtx) => digits(ctx.customerId);
const last = (rn?: string) => (rn ? rn.split("/").pop() ?? rn : "");

// ---------- keyword ideas ----------
const COMPETITION = new Set(["LOW", "MEDIUM", "HIGH"]);

export const generateKeywordIdeas: GoogleStudioApi["generateKeywordIdeas"] = (ctx, input) => guard(async () => {
  const seeds = input.seeds.map((s) => s.trim()).filter(Boolean).slice(0, 20);
  if (!seeds.length && !input.url) throw new UnsupportedError("Type at least one product or topic, or give your website address.");
  const body: Record<string, unknown> = {
    language: `languageConstants/${digits(input.languageId ?? "1000")}`,
    geoTargetConstants: (input.geoTargetIds?.length ? input.geoTargetIds : ["2356"]).map((g) => `geoTargetConstants/${digits(g)}`),
    keywordPlanNetwork: "GOOGLE_SEARCH",
    pageSize: Math.min(Math.max(input.limit ?? 50, 1), 1000),
    includeAdultKeywords: false,
  };
  if (seeds.length && input.url) body.keywordAndUrlSeed = { url: input.url, keywords: seeds };
  else if (seeds.length) body.keywordSeed = { keywords: seeds };
  else body.urlSeed = { url: input.url };
  const res = (await googleAdsPost(ctx.connectionId, `customers/${cust(ctx)}:generateKeywordIdeas`, body, login(ctx))) as { results?: GoogleRow[] };
  return (res.results ?? []).map((r): KeywordIdea => {
    const comp = str(pick(r, "keywordIdeaMetrics.competition")) ?? "";
    const avg = pick(r, "keywordIdeaMetrics.avgMonthlySearches");
    const low = pick(r, "keywordIdeaMetrics.lowTopOfPageBidMicros");
    const high = pick(r, "keywordIdeaMetrics.highTopOfPageBidMicros");
    return {
      text: str(r.text) ?? "",
      avgMonthlySearches: avg === undefined ? undefined : num(avg),
      competition: COMPETITION.has(comp) ? (comp as KeywordIdea["competition"]) : "UNKNOWN",
      lowBidInr: low === undefined ? undefined : fromMicros(str(low) ?? 0),
      highBidInr: high === undefined ? undefined : fromMicros(str(high) ?? 0),
    };
  }).filter((i) => i.text);
});

// ---------- geo ----------
const GEO_TYPES: Record<string, GeoSuggestion["type"]> = { State: "State", City: "City", District: "District", Country: "Country", Province: "State", "Union Territory": "State" };

export const suggestGeoTargets: GoogleStudioApi["suggestGeoTargets"] = (ctx, q) => guard(async () => {
  const name = q.trim();
  if (name.length < 2) return [];
  const res = (await googleAdsPost(ctx.connectionId, "geoTargetConstants:suggest", {
    locale: "en", countryCode: "IN", locationNames: { names: [name] },
  }, { ...login(ctx), useDefaultLogin: false })) as { geoTargetConstantSuggestions?: GoogleRow[] };
  return (res.geoTargetConstantSuggestions ?? []).map((s): GeoSuggestion => {
    const g = (s.geoTargetConstant ?? {}) as GoogleRow;
    return {
      id: str(g.id) ?? last(str(g.resourceName)),
      name: str(g.name) ?? "",
      canonicalName: str(g.canonicalName) ?? str(g.name) ?? "",
      type: GEO_TYPES[str(g.targetType) ?? ""] ?? "Other",
      reach: s.reach === undefined ? undefined : num(s.reach),
    };
  }).filter((g) => g.id);
});

// ---------- preview (validateOnly) ----------
export const previewSearchCampaign: GoogleStudioApi["previewSearchCampaign"] = (ctx, spec) => guard(async () => {
  const local = localSpecProblems(spec);
  let built;
  try {
    built = buildAdvancedSearchOperations({ customerId: cust(ctx), draftId: "preview", name: spec.name, spec, startPaused: true });
  } catch (e) {
    return emptyPreview(spec, [{ message: e instanceof Error ? e.message : "The campaign setup is incomplete." }]);
  }
  const errors = local.map((message) => ({ message }));
  let validation: SearchPreviewResult["validation"] = { ok: errors.length === 0, errors };
  if (!errors.length) validation = await googleAdsValidateBatch(ctx.connectionId, cust(ctx), built.operations, login(ctx));
  const kwCount = spec.groups.reduce((n, g) => n + dedupeKeywords(g.keywords).keywords.length, 0);
  const hints = spec.groups.map((g) => ({ groupName: g.name, ...estimateAdStrength(g.rsa, g.keywords) }));
  const summary = [
    `One Search campaign "${spec.name}", created paused (nothing runs until you launch it).`,
    `Daily budget Rs ${spec.budgetDailyInr}. On a busy day Google may spend up to twice that, but never more than double over a month.`,
    `${spec.groups.length} ad group${spec.groups.length === 1 ? "" : "s"} with ${kwCount} keyword${kwCount === 1 ? "" : "s"} and one text ad each.`,
    `Shown in ${spec.locations.includeIds.length || 1} place${spec.locations.includeIds.length === 1 ? "" : "s"}${spec.locations.excludeIds?.length ? `, skipping ${spec.locations.excludeIds.length}` : ""}.`,
    ...(spec.schedule?.length ? [`Ads run only in ${spec.schedule.length} time window${spec.schedule.length === 1 ? "" : "s"} (IST).`] : []),
    ...(validation.ok ? ["Google checked this setup and found no problems."] : ["Google found problems. Fix them before creating."]),
  ];
  return {
    ok: validation.ok,
    validation,
    summary,
    adStrengthHints: hints,
    operations: countOperations(built.operations),
    worstCaseDailyInr: spec.budgetDailyInr * 2,
  };
});

function localSpecProblems(spec: SearchCampaignAdvancedSpec): string[] {
  const out: string[] = [];
  spec.groups.forEach((g) => checkRsaLimits(g.rsa).forEach((p) => out.push(`${g.name}: ${p}`)));
  spec.groups.forEach((g) => { if (!dedupeKeywords(g.keywords).keywords.length) out.push(`${g.name}: add at least one keyword.`); });
  return out;
}

function emptyPreview(spec: SearchCampaignAdvancedSpec, errors: { message: string }[]): SearchPreviewResult {
  return { ok: false, validation: { ok: false, errors }, summary: ["The campaign is not complete yet."], adStrengthHints: [], operations: [], worstCaseDailyInr: spec.budgetDailyInr * 2 };
}

// ---------- user lists ----------
const userListRn = (ctx: GoogleCtx, id: string) => `customers/${cust(ctx)}/userLists/${digits(id)}`;

async function mutateUserList(ctx: GoogleCtx, create: Record<string, unknown>): Promise<GoogleCreatedList> {
  const res = (await googleAdsPost(ctx.connectionId, `customers/${cust(ctx)}/userLists:mutate`, { operations: [{ create }] }, login(ctx))) as { results?: { resourceName?: string }[] };
  const resourceName = res.results?.[0]?.resourceName;
  if (!resourceName) throw new UnsupportedError("Google did not confirm the new audience. Check Google Ads before retrying.");
  return { userListId: last(resourceName), resourceName, name: str(create.name) ?? "" };
}

const lifeSpan = (days?: number) => Math.min(540, Math.max(1, Math.round(days ?? 540)));

export const createUserList: GoogleStudioApi["createUserList"] = (ctx, input) => guard(async () => {
  if (!input.name.trim()) throw new UnsupportedError("Give the audience a name.");
  return mutateUserList(ctx, {
    name: input.name.trim().slice(0, 120), description: input.description?.slice(0, 500), membershipLifeSpan: lifeSpan(input.membershipDays),
    crmBasedUserList: { uploadKeyType: "CONTACT_INFO", dataSourceType: "FIRST_PARTY" },
  });
});

export const createWebsiteVisitorsList: GoogleStudioApi["createWebsiteVisitorsList"] = (ctx, input: WebsiteVisitorsListInput) => guard(async () => {
  if (input.rule.type !== "URL_CONTAINS") throw new UnsupportedError("Event-based audiences are not available yet. Use a page address rule, like /products.");
  if (!input.rule.value.trim()) throw new UnsupportedError("Enter the part of the page address that visitors must have seen.");
  return mutateUserList(ctx, {
    name: input.name.trim().slice(0, 120), membershipLifeSpan: lifeSpan(input.membershipDays),
    ruleBasedUserList: {
      prepopulationStatus: "REQUESTED",
      flexibleRuleUserList: {
        inclusiveRuleOperator: "AND",
        inclusiveOperands: [{ rule: { ruleItemGroups: [{ ruleItems: [{ name: "url__", stringRuleItem: { operator: "CONTAINS", value: input.rule.value.trim() } }] }] } }],
      },
    },
  });
});

const KIND: Record<string, GoogleUserListItem["kind"]> = { CRM_BASED: "CUSTOMER_MATCH", RULE_BASED: "WEBSITE_VISITORS", LOGICAL: "CUSTOM_SEGMENT" };

export const listUserLists: GoogleStudioApi["listUserLists"] = (ctx) => guard(async () => {
  const rows = await googleAdsSearch(ctx.connectionId, cust(ctx),
    "SELECT user_list.id, user_list.name, user_list.type, user_list.size_for_search, user_list.size_for_display, user_list.membership_status FROM user_list WHERE user_list.type != 'LOOKALIKE' LIMIT 500", login(ctx));
  return rows.map((r): GoogleUserListItem => {
    const status = str(pick(r, "userList.membershipStatus")) ?? "UNKNOWN";
    const sizeSearch = num(pick(r, "userList.sizeForSearch"));
    return {
      userListId: str(pick(r, "userList.id")) ?? "", name: str(pick(r, "userList.name")) ?? "Audience",
      kind: KIND[str(pick(r, "userList.type")) ?? ""] ?? "OTHER",
      sizeSearch, sizeDisplay: num(pick(r, "userList.sizeForDisplay")), status,
      // Google shows 0 until a list has 100 members; it needs more to serve.
      ready: status === "OPEN" && sizeSearch >= 100,
    };
  }).filter((l) => l.userListId);
});

// ---------- customer match upload ----------
const UPLOAD_CHUNK = 10_000;

/** Creates ONE offline user data job for a whole upload. Returns its resource name (persist it). */
export async function startCustomerMatchJob(ctx: GoogleCtx, userListId: string): Promise<string> {
  return guard(async () => {
    const job = (await googleAdsPost(ctx.connectionId, `customers/${cust(ctx)}/offlineUserDataJobs:create`, {
      job: {
        type: "CUSTOMER_MATCH_USER_LIST",
        customerMatchUserListMetadata: { userList: userListRn(ctx, userListId), consent: { adUserData: "GRANTED", adPersonalization: "GRANTED" } },
      },
    }, login(ctx))) as { resourceName?: string };
    if (!job.resourceName) throw new UnsupportedError("Google did not start the upload. Try again.");
    return job.resourceName;
  });
}

/** Adds one batch (max 10,000 rows per request) to an existing job. */
export async function addCustomerMatchRows(ctx: GoogleCtx, jobName: string, rows: CustomerMatchHashedRow[]): Promise<{ rowsSent: number; rowsInvalid: number }> {
  return guard(async () => {
    const { valid, invalid } = partitionHashedRows(rows);
    let sent = 0;
    for (let i = 0; i < valid.length; i += UPLOAD_CHUNK) {
      const chunk = valid.slice(i, i + UPLOAD_CHUNK);
      await googleAdsPost(ctx.connectionId, `${jobName}:addOperations`, { operations: customerMatchOperations(chunk), enablePartialFailure: true }, login(ctx));
      sent += chunk.length;
    }
    return { rowsSent: sent, rowsInvalid: invalid };
  });
}

/** Starts processing once, after the last batch. */
export async function runCustomerMatchJob(ctx: GoogleCtx, jobName: string): Promise<void> {
  await guard(async () => { await googleAdsPost(ctx.connectionId, `${jobName}:run`, {}, login(ctx)); });
}

/** Single-shot helper (small lists): one job, all rows, run. */
export const uploadCustomerMatch: GoogleStudioApi["uploadCustomerMatch"] = async (ctx, userListId, rows: CustomerMatchHashedRow[]) => {
  const { valid, invalid } = partitionHashedRows(rows);
  if (!valid.length) return { userListId, rowsSent: 0, rowsInvalid: invalid, message: "None of the rows had a usable email or phone number." };
  const job = await startCustomerMatchJob(ctx, userListId);
  const r = await addCustomerMatchRows(ctx, job, valid);
  await runCustomerMatchJob(ctx, job);
  const result: CustomerMatchUploadResult = {
    userListId, rowsSent: r.rowsSent, rowsInvalid: invalid, jobId: last(job),
    message: "Sent to Google. Matching usually takes a few hours (up to a day). Lists under 100 matched people show as empty.",
  };
  return result;
};

// ---------- shared negative list ----------
export const createSharedNegativeList: GoogleStudioApi["createSharedNegativeList"] = (ctx, input: SharedNegativeListInput) => guard(async () => {
  const kws = dedupeKeywords(input.keywords).keywords;
  if (!input.name.trim()) throw new UnsupportedError("Give the list a name.");
  if (!kws.length) throw new UnsupportedError("Add at least one word to block.");
  const cid = cust(ctx);
  const temp = `customers/${cid}/sharedSets/-1`;
  const ops = [
    { sharedSetOperation: { create: { resourceName: temp, name: input.name.trim().slice(0, 120), type: "NEGATIVE_KEYWORDS" } } },
    ...kws.map((k) => ({ sharedCriterionOperation: { create: { sharedSet: temp, keyword: { text: k.text, matchType: k.matchType } } } })),
  ];
  const res = await googleAdsMutateBatch(ctx.connectionId, cid, ops, login(ctx));
  const rn = str(pick(res[0] ?? {}, "sharedSetResult.resourceName"));
  if (!rn) throw new UnsupportedError("Google did not confirm the new list. Check Google Ads before retrying.");
  const out: SharedListResult = { sharedSetId: last(rn), name: input.name.trim(), keywordCount: kws.length };
  return out;
});

export { toMicros };
