# Gap analysis 03 - Section 6 Campaign Manager

Method: read-only inspection of src/app/(app)/campaigns, src/components/campaigns, src/server/campaigns, rules, reports, prisma/schema.prisma, nav.ts. Judged by code.

## Baseline (what exists)
- Nav: only flat items (/campaigns, /meta-ads, /google-ads, /rules, /reports). No Campaign Manager sub-nav, no Meta/Google top toggle.
- /campaigns: `src/app/(app)/campaigns/page.tsx` + `src/components/campaigns/campaign-table.tsx` (tanstack table, bespoke, NOT a shared DataTable) + `campaign-toolbar.tsx` (ColumnChooser, saved views in localStorage). Data: `src/server/campaigns/list.ts` (7-day window only, take 1000).
- /campaigns/[id]: detail page lists adsets/ads (no per-adset metrics).
- Rules: `src/server/rules/{conditions,evaluate,actions,templates}.ts`, `src/components/rules/rule-builder.tsx`, model AutomationRule (scope JSON, conditions JSON, BUDGET_INCREASE_PCT/DECREASE_PCT, maxBudgetCap, cooldown, requireApproval) + RuleRun history.
- Reports: ReportDefinition/Schedule/Run; kinds DSR, MOM_EXECUTIVE, PRODUCT_CREATIVE_MATRIX, CUSTOM; email via Resend `src/server/notify.ts`; cron `src/server/reports/cron.ts`; BullMQ REPORTS queue.
- Data: InsightDaily wide fact table at ACCOUNT/CAMPAIGN/ADSET/AD level (spend, impressions, clicks, linkClicks, purchases, value, addToCart, initiateCheckout, frequency, extra Json). No breakdown dimensions (age/gender/placement/region/device/keyword/search term) stored. Organization.currency exists (default INR). UtmTemplate model exists. SpendCategory (Performance/Branding/Retention) on Campaign.
- No GA4, no WhatsApp, no LLM/AI code in src, no sales-channel field on Order.

## Bullet-by-bullet

### 6.0 Top-level Meta/Google toggle
- PARTIAL. Platform filter dropdown exists in campaign-toolbar; /meta-ads and /google-ads are separate studios. No module-wide toggle. Effort S (a `?platform=` param plus a layout segmented control shared by new sub-pages). Data model: none. Reuse: `server/analytics/filters.ts` (Channel). Risk: low.

### 6.1 Campaigns & Adsets
- Inline on/off per row: DONE (campaign-table.tsx Switch; optimistic, undo, resume confirm, bulk status, duplicate, inline budget/target ROAS edit; guards in server/campaigns/guards.ts).
- Columns: PARTIAL. Have spend, purchases, ROAS, CPA, budget, target ROAS, trend. MISSING: frequency, cart adds (InsightDaily.addToCart/frequency exist, just not selected in list.ts), impressions/clicks/CTR/CPC. Effort S.
- Status tabs All/Active/Paused: DONE as quick views (no counts; S).
- Filters: PARTIAL. Have q, platform, status, bucket (Performance/Branding/Retention). MISSING: objective (field exists), ownership (no concept), duration (startTime/endTime exist), "more filters". Effort S-M. Data model: ownership needs tags (see 6.8).
- Sort: DONE. Date range: MISSING (hard-coded 7d). M: make list.ts accept a range; reuse date-range-picker in components/dashboard.
- "View Adsets" drill-down: PARTIAL. Detail page lists adsets/ads without metrics or toggles; no expandable row. Effort M (InsightDaily level ADSET; verify changeEntityAction handles ADSET).
- Create New Campaign: DONE (/campaigns/new wizard, components/launcher).
- Risk: table is bespoke (~250 lines); spec wants a shared DataTable. Extract once (see Cross-cutting).

### 6.2 Automation
- Budget Optimization rules: PARTIAL (engine largely DONE). AutomationRule supports ROAS conditions over Nd windows, increase/decrease pct, max cap, cooldown, platform/category scope, per-rule enable toggle, run history (components/rules/runs.tsx), 50% auto-increase guard. MISSING: dedicated "Budget Optimization" tab, min-budget floor (only maxBudgetCap), targeting by objective/channelType (scope has category/nameContains only), template presets for the two spec examples. Effort S-M. Data: `minBudgetFloor` can live in scope JSON (no migration). Reuse: rule-builder.tsx, rules-client.tsx, templates.ts. Risk: automated budget changes on live spend; keep requireApproval default true.
- Automated Reports (daily email toggle + recipients): PARTIAL. ReportSchedule gives cron + recipients + formats, email works if Resend configured. MISSING: a simple org-level "daily campaign report" toggle UI. Effort S (creates a ReportDefinition+Schedule under the hood).
- WhatsApp communication (toggle, up to 5 numbers, daily WA report, ownership group): MISSING. No provider code. Effort L (WhatsApp Cloud API/Gupshup, template approval, opt-in). Data: new per-org notification settings {kind, numbers[], enabled, ownershipGroup}. Risk: provider approval, cost, compliance; stub behind env flag. Reuse: notify.ts pattern, reports cron.
- Report currency: MISSING in UI; Organization.currency exists but no FX conversion anywhere. Effort M. Data: `FxRate {date, from, to, rate}`; conversion in report build. Risk: InsightDaily has no currency column, so cross-currency normalisation can be silently wrong.

### 6.3 Configuration (no campaign-settings page exists; /settings/data-filters and /settings/targets are different)
Common need: one per-org `OrgSettings` Json model plus a tabbed settings page. Scaffold S-M. AppSetting is global and vault-encrypted, not suitable.
- Brand logo upload: MISSING. StudioUpload/CreativeAsset + storage.ts exist for the upload (S); applying it as creative overlay is not implemented (M-L).
- Default gender/age by product type: MISSING. Targeting fields exist (meta-studio/targeting-fields.tsx, lib/campaigns/spec.ts) to consume defaults. Effort S-M. Data: config Json {productType -> gender/age}. Verify Product has a usable type field.
- UTM auto-tagging templates: PARTIAL. UtmTemplate model (source/medium/campaign/content/term, per platform, default), lib/campaigns/utm.ts, launcher/step-utm.tsx. MISSING: standalone CRUD page and applying to already-live ads. Effort S-M.
- Attribution window selector: MISSING. Nothing in connectors or schema. Effort M: setting, pass attribution windows to Meta insights / Google conversion window, resync; InsightDaily stores one window, so changing needs backfill. Risk: numbers mismatch Ads Manager.
- Ad text rotation frequency: MISSING. Effort M-L: scheduled job rotating primaryText/headline variants through write APIs; AdCreative holds text. Data: config + variant sets.
- Campaign filters per channel: MISSING (ExclusionRule/data-filters UI is a pattern to reuse). Effort S once ownership exists.
- Funnel attribute mapping: MISSING. Analog: SpendCategoryRule (`server/spend-category.ts`, `components/settings/category-rules.tsx`) clone it. Effort M. Data: `funnelStage` enum on Campaign + FunnelRule model (or generalise SpendCategoryRule).
- Audience exclusion (account-wide, geo table): MISSING. AudienceDef + meta-studio audiences hub reusable for picker/push. Geo table needs breakdown data not stored (demo/geo.ts is seeded demo only). Effort L (Meta breakdown sync + apply exclusion to every adset via API). Risk: bulk writes to live adsets.
- Order report settings (exclude sales channels): MISSING. Order has no sales-channel column. Effort M. Data: add Order.salesChannel (backfill from Shopify source_name) + config list; filter hook in analytics/filters.ts. Risk: changes revenue numbers everywhere.

### 6.4 Analytics > Reports (Default/Funnel/ROAS/Orders views)
- MISSING as a screen. /reports covers DSR/MoM/matrix templates, not column-view tables. Effort M-L. spend/impr/clicks/CTR/CPC derive from InsightDaily; NCAC needs new-vs-returning customers (Customer/Order exist; metrics engine in src/lib/metrics likely can compute, verify). Funnel view needs funnelStage (6.3). Orders view needs order-to-campaign attribution (likely absent via UTM; risk). Reuse: metrics engine and custom metrics, ColumnChooser, saved views, export in server/reports/export (add CSV, S).

### 6.5 Other reports
- Branding report: PARTIAL. spendCategory BRANDING exists with category filters; no report page. S-M after 6.4.
- OMNI (offline + online): MISSING; no offline/POS model. L (at least CSV ingest of offline sales).
- MOF (GA4): MISSING; no GA4 connector. L (OAuth, GA4 Data API, Connection provider, tables). Risk: Google OAuth scope verification.

### 6.6 Performance Analysis sub-nav
- Platform Analysis: PARTIAL (dashboard channel-table.tsx). S-M.
- Campaign / Adset / Ad Analysis: PARTIAL; InsightDaily has levels CAMPAIGN/ADSET/AD. S-M each once DataTable exists.
- Creative Analysis: PARTIAL. AdCreative.kind (IMAGE/VIDEO/CAROUSEL/CATALOG), Ad.creativeId, InsightDaily.creativeExtId exist; spec types (Smart Carousel/Newsfeed) need mapping. M. Verify creative-level rows populate for real accounts.
- Audience Segmentation: MISSING. No breakdown storage. L: new `InsightBreakdown {orgId, level, entityExtId, date, dimension, value, metrics}` + Meta breakdown sync.
- Region Analysis: MISSING (same breakdown table; India state mapping via lib/india/pincode.ts helps Shopify side only). L.
- Organic vs Paid: MISSING; needs GA4 or Shopify referrer data. L.
- Sub-nav: clone components/google-studio/subnav.tsx.

### 6.7 Google Analysis sub-nav
- Campaign Analysis, Ad Performance: PARTIAL. S-M.
- Keyword / Search Term Analysis: MISSING. /google-ads/keywords is a keyword-list library (KeywordList), not performance. Needs GAQL keyword_view/search_term_view in src/connectors/google/client.ts + storage. L. Risk: row volume, API quota.
- Channel Performance: PARTIAL. Campaign.channelType exists; group-by is trivial. S.

### 6.8 Meta Analysis + Campaign Tag Manager
- Meta Analysis: PARTIAL. /meta-ads is a builder studio, not analysis; data available. S-M after 6.4.
- Campaign Tag Manager: MISSING. M. Data: `CampaignTag` + `CampaignTagLink` (or tags String[] on Campaign). Also unlocks the "ownership" filter (6.1) and report grouping. Reuse category-rules UI pattern (auto-tag by name rule).

### 6.9 Bleed Agent (AI recommendations, async)
- MISSING. No LLM integration, no recommendation model, no UI. Effort L (M if heuristic-first). Plan: `AgentRun {orgId,status,input,result Json}` + new BullMQ queue (queues.ts pattern) + polling endpoint. Phase 1 deterministic engine reusing rules evaluate/conditions + metrics (waste = spend on campaigns below target ROAS). Phase 2 LLM narration via Anthropic API (key through settings store like email provider). "Configure Targets": Target model + /settings/targets and analytics/pacing.ts already exist. Risk: hallucinated savings; compute numbers deterministically, LLM only phrases; apply actions via changeEntityAction + approval queue (RuleRun PENDING_APPROVAL pattern).

## Cross-cutting
1. Extract shared DataTable/ReportView (from campaign-table.tsx + ColumnChooser + date-range-picker + CSV export). Everything in 6.4-6.8 depends on it. M-L; do first.
2. Breakdown table + connector sync (age/gender/placement/region; Google keyword/search term). Unlocks about 6 screens; biggest connector work. L.
3. Per-org OrgSettings Json model for 6.3, notifications, currency, attribution.
4. Nav: add Campaign Manager group with sub-nav (nav.ts is flat; crumbsFor handles two levels).
5. nav.ts and schema.prisma are shared files; coordinate migrations with the other workflow.

## Tally
DONE: inline toggles, sort, create campaign, status quick views. PARTIAL about 14 (budget rules engine, auto email reports, UTM, columns/filters, adset drill-down, channel/creative/campaign/adset/ad analysis, branding report). MISSING about 16 (WhatsApp, currency/FX, attribution window, text rotation, audience exclusion, order settings, funnel mapping, logo, default targeting, GA4/MOF, OMNI, breakdown analyses, keyword/search-term, tag manager, Bleed Agent, organic vs paid).
