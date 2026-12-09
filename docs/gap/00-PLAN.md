# 00-PLAN: AdPilot India -> Product Performance Management Platform

Synthesised from docs/gap/01..04 and BUILD_INSTRUCTIONS.md. Effort: S <1d, M 2-4d, L >1wk. Read-only analysis; nothing in src touched.

## 1. Verdict
Roughly 15-20% of the spec exists, almost all of it as plumbing, not as the spec's screens. Strong and reusable: auth/multi-tenant, Shopify/Meta/Google connectors, the KPI dashboard (kpi-card, sparkline, delta), campaign list with inline toggles/budget edit, the AutomationRule/RuleRun engine (ROAS windows, budget +/-%, caps, cooldown, approval), dynamic Product Sets with push to Meta/Google, reports with schedules/PDF/XLSX, UTM templates, asset hub, demo mode. Truly done spec bullets are few (inline campaign toggles, sort, create campaign, dynamic product sets, login). Biggest structural gaps: (a) no product-level ad data for Meta (Google shopping only), which gates Product Analytics, Stop Loss, Quadrants, Hero/Zero tables, Products "Excluded"; (b) no generic DataTable/ReportView (three bespoke tables) though ~15 spec screens need it; (c) no LLM code at all; (d) no breakdown table (age/region/placement/keyword) for about 8 analysis screens; (e) no offline/GA4/CAPI/WhatsApp/Snapchat sources. About 100 spec bullets: ~5 DONE, ~25 PARTIAL, ~70 MISSING.

## 2. Module status
| Spec module | Status | Note |
|---|---|---|
| 1 Core shell and auth | PARTIAL | auth done (other workflow); flat nav, no global date picker/FAB/notifications |
| 2 Dashboard | PARTIAL | KPI cards ok; stop-loss, OOS donut, quadrants, hero tables missing |
| 3 Product Intelligence | MISSING (Sets DONE) | no analytics table, groups, stoploss, size availability |
| 4 Omni Analytics | MISSING | no CAPI/EMQ, store report; media mix data only partial |
| 5 Catalog Automation | MISSING | no compositor, overlays, credits; asset hub PARTIAL |
| 6 Campaign Manager | PARTIAL | list + rules engine + create wizard; analysis/reports/config/WhatsApp/Bleed missing |
| 7 Creative Manager | MISSING | /creatives is only AssetHub; no hooks, ads list, creative agent |
| 8 Catalog Manager | MISSING | no products table, feed mgmt, mapping, debugger, AI titles |
| 9 Integrations/Settings | PARTIAL | connect hub exists; no sectioned page, Snapchat/GA4/GTM/retail/apps |
| Design/UX (DataTable, RuleBuilder) | PARTIAL | two divergent rule builders, three tables |

## 3. Shared foundations (Phase 0, build first; ~2 weeks, single owner each)
All shared files overlap with another workflow editing shell/auth/setup/url files. Schedule Phase 0 after that lands; do not start in parallel.

| Foundation | Exact paths | Effort | Notes |
|---|---|---|---|
| Generic DataTable | src/components/data/data-table.tsx (+ column-picker.tsx, table-toolbar.tsx, csv.ts, use-table-state.ts) | M | @tanstack/react-table; props: id, columns, rows, serverMode, onExport, sticky header, search, filter chips, persisted column visibility per id, CSV export, empty/loading. Migrate studio/data-table-lite.tsx to wrap it; leave campaign-table.tsx for Phase 2 migration |
| ReportView | src/components/data/report-view.tsx, src/server/reports/views.ts | M | DataTable + URL date range + canned views + Save Report (ReportDefinition kind CUSTOM or new PRODUCT_ANALYTICS, config Json) + existing schedule-dialog |
| Generic RuleBuilder | src/components/rules/rule-shell.tsx (list row: name, toggle, edit/history/duplicate, Add Rule), refactor rules/rule-builder.tsx to take entityType + metric catalogue + onSave | M | AutomationRule gains entityType, exemptions, exclusionCapPct, managedKey (migration). Fold catalog/rule-builder.tsx tree UI into it later; do not merge now |
| Nav restructure | src/components/shell/nav.ts (NavItem.children, badge: Beta/Soon/Locked), sidebar.tsx (icon rail + flyout), crumbsFor, command-palette, shortcuts | M | Sections: Dashboard, Product Intelligence, Omni Analytics, Catalog Automation, Creative Manager, Campaign Manager, Catalog Manager, Notifications, Integrations/Settings, Apps. Keep existing routes; add Badge variants beta/soon |
| Global date-range | src/components/shell/date-range-provider.tsx using existing dashboard/date-range-picker.tsx, mounted in app-shell header; hook useDateRange() reading URL params via parseFilters | M | Every new page must read it; Overview already does |
| Global create FAB | src/components/shell/create-fab.tsx, create-dialog.tsx | M | Tabs Campaign/AdSet/Ad; routes into /campaigns/new, meta-studio and google-studio builders; AdSet/Ad standalone creation deferred (disabled with "Soon") |
| Notification centre | src/app/(app)/notifications/page.tsx, src/server/notifications/{emit,list}.ts, components/notifications/*; prisma Notification (orgId, type, entityType, entityId, readAt, payload, dedupeKey) | L | Emit from sync-run.ts, rules engine, audit.ts; Billing chip empty until credits exist; retention job |
| Product insights fact table | prisma ProductInsightDaily (orgId, platform, productId, sku, date, spend, impressions, clicks, purchases, value; unique per day/platform/product); src/server/analytics/product-insights.ts; Meta pull in src/connectors/meta (product_id breakdown); demo generator in generators-insights.ts | L | Gates Phases 1-3 and 6. Do before any product screen |
| OrgSettings | prisma OrgSettings (orgId unique, config Json) + src/server/org-settings.ts + zod schema | S-M | Hosts creative automation toggles, currency, attribution, funnel and notification settings |
| AI module | src/server/ai/{client,usage,prompts}.ts, @anthropic-ai/sdk, env ANTHROPIC_API_KEY, AiUsage ledger, isSample flag, SampleBadge component (extend demo/demo-badge.tsx) | M | Needed from Phase 4 |

## 4. Phased build plan (spec priority order)
File-ownership rule: each builder owns a disjoint route + component + server folder. Shared files (nav.ts, schema.prisma, rules engine) are touched only by the foundation owner; builders submit migration snippets that the owner merges in order.

### Phase 1: Dashboard + Product Analytics (spec items 2, 3 partial)
- Scope: dashboard widgets (Product Stop Loss, OOS donut, Quadrants, Hero/High-Growth/Zero tables, Meta/Google split in KPI cards, Catalog Ad Spend metric, sync status popover); Product Analytics page with Analyze By, search, filters, column picker, chart toggle, CSV, Save Report, schedule, 5 canned reports; Product Groups.
- New routes: /product-intelligence (redirect), /product-intelligence/analytics, /product-intelligence/groups; dashboard stays /overview.
- Prisma: ProductInsightDaily (Phase 0); ProductSet.purpose (SET|GROUP); ReportKind.PRODUCT_ANALYTICS; optional ProductQuadrantSnapshot (orgId, date, bucket, productCount, spend) for trend; Order/Variant untouched.
- Extract first: DataTable, ReportView, donut chart (components/dashboard/donut.tsx), quadrant classifier pure fn src/lib/product/quadrants.ts (thresholds in OrgSettings), metrics registry additions (catalog_spend).
- Ownership: A) src/app/(app)/product-intelligence/**, src/components/product-intel/**, src/server/product-intel/**; B) src/components/dashboard/widgets/** + src/app/(app)/overview/** (widgets only), src/lib/product/**; C) connector/product insight ingestion src/connectors/meta/product-insights.ts, src/server/demo/generators-product.ts.
- Demo data: per-product daily spend/revenue for both platforms, skewed so all 4 quadrants, zero-revenue and OOS-with-revenue products exist; sample badge not needed in demo mode (whole app is demo) but label allocation estimates.
- Acceptance: Analytics table sorts/filters 5k products under 1s (server pagination); CSV equals on-screen rows; quadrant counts sum to product count; Meta+Google columns sum to totals within 0.5%; Save Report round-trips and a schedule sends via existing cron; dashboard widgets respect global date range.
- Risks: real Meta product_id breakdown may only cover catalog ads; otherwise label Meta columns "allocated". Collections double counting: Analyze By collection must be flagged.

### Phase 2: Campaign Manager basics (item 6.0, 6.1, 6.4)
- Scope: Meta/Google module toggle; campaigns table gains frequency, cart adds, impressions, CTR, CPC, date range, counts on status tabs, objective/duration filters, expandable adsets with metrics and toggles; Analytics > Reports with Default/Funnel/ROAS/Orders views; Campaign Tag Manager (also provides "ownership"); funnel mapping.
- Routes: /campaign-manager (layout with sub-nav and platform toggle), /campaign-manager/campaigns (re-exports /campaigns; keep old route), /campaign-manager/reports, /campaign-manager/tags, /campaign-manager/performance/[platform|campaign|adset|ad|creative], /campaign-manager/google/[campaigns|ads|channels], /campaign-manager/config.
- Prisma: CampaignTag, CampaignTagLink; Campaign.funnelStage (enum TOP/MID/BOTTOM/UNSET) + FunnelRule (clone SpendCategoryRule); Order.salesChannel (backfill from Shopify source_name); OrgSettings keys for attribution, report currency.
- Extract first: migrate campaign-table.tsx to DataTable; list.ts accepts range; subnav cloned from google-studio/subnav.tsx.
- Ownership: A) src/app/(app)/campaign-manager/{layout,reports,performance}/**, src/server/campaign-manager/reports/**; B) campaigns table migration src/components/campaigns/**, src/server/campaigns/**; C) tags + funnel + config src/app/(app)/campaign-manager/{tags,config}/**, src/server/campaign-manager/config/**.
- Demo data: tags/ownership groups on seeded campaigns, funnel stage, salesChannel on orders, new-vs-returning flag for NCAC.
- Acceptance: toggling a campaign still hits guards and audit; table totals equal /overview totals for same range; funnel view sums to total spend; CSV export per view.
- Risks: NCAC and Orders view need order-to-campaign attribution (UTM-based, partial); salesChannel exclusion changes revenue everywhere, behind a setting with a visible banner. Attribution-window setting cannot re-window stored InsightDaily without backfill: ship the selector as informational for Phase 2, or defer.
- Deferred in this phase: breakdown-based screens (Audience, Region, Keyword, Search Term), see Phase 7.

### Phase 3: Stop Loss + budget automation (items 3 stoploss, 6.2, 7 automation)
- Scope: Product Stoploss (rule rows, exclusion cap, exemption list, run log download, dry-run, approval default on); Budget Optimization tab with min/max floors and the two spec presets; Creative Manager automation toggles (Auto Price Update, Pause OOS ads, Stop Loss for Creative/Ads, frequency); Dashboard "Set Stop Loss" shortcuts.
- Routes: /product-intelligence/stoploss, /campaign-manager/automation (tabs Budget, Reports, WhatsApp stub, Currency), /creative-manager/automation.
- Prisma: AutomationRule.entityType/exemptions/exclusionCapPct/managedKey; StoplossExemption (orgId, productId); RuleRun reused for product runs (entityExtId = product id) with downloadable CSV; system ProductSet "stoploss-excluded" (flag on ProductSet) pushed through existing push-meta/push-google.
- Extract first: generic RuleBuilder + rule-shell (Phase 0); product evaluator src/server/rules/product-evaluator.ts and "linked stock = 0" condition; metric catalogues per entity type src/lib/rules/catalogues.ts.
- Ownership: A) src/server/rules/** (evaluators, actions) and src/components/rules/** (single owner); B) src/app/(app)/product-intelligence/stoploss/**; C) src/app/(app)/campaign-manager/automation/** and src/app/(app)/creative-manager/automation/**.
- Demo data: rules pre-seeded in each tab, run history with excluded products and savings estimates.
- Acceptance: dry run lists products without side effects; cap never exceeded (assert in transaction); exempt product never excluded; every live action writes RuleRun + AuditLog; budget rule never exceeds 50% auto-increase guard or cap/floor.
- Risks: live spend changes; keep requireApproval default true; "saved spend" is an estimate and must say so. Creative-level dedupe across ads sharing a creative is new logic.

### Phase 4: AI Hooks + hooks suite (item 7)
- Scope: Rule-Based Hooks (20 slots, regex parse with safe-regex), Hook Analysis table, Hook View, AI Hooks UI with 14 dimensions + free-text dimension, ranked tables, confidence dots, Request Access, "Try it on my ads" sample mode; Creative Agent gate shell. Real AI tagging in sub-phase 4b (images only first).
- Routes: /creative-manager/hooks/{analysis,rule-based,ai,view}, /creative-manager/agent.
- Prisma: HookSlot, AdHook (source RULE|AI), AiHookDimension, AiHookTag (adId, dimension, value, confidence, model), HookAccessRequest, Organization.aiHooksEnabled (or OrgSettings); InsightDaily.linkClicks already present (verify inline-link CTR/CPC).
- Extract first: DataTable; confidence-dots component src/components/ui/confidence-dots.tsx (pure fn of ads count + spend); SampleBadge; hook parser src/lib/hooks/parse.ts with unit tests.
- Ownership: A) src/app/(app)/creative-manager/hooks/** + src/server/hooks/** (rule hooks, analysis); B) AI hooks UI + sample dataset src/components/ai-hooks/**, src/server/ai-hooks/sample.ts; C) src/server/ai/** + tagging worker (4b only).
- Demo data: sample AI Hooks dataset (14 dimensions, 4-8 values each, ROAS/ads/spend share, mixed confidence) clearly marked SAMPLE; ad names with a naming convention so rule hooks work.
- Acceptance: parsing unit tests (delimiter, index, regex, ReDoS rejection); sample mode always shows Sample badge; access request writes row and emails; confidence is computed from data not model; Creative Agent card disabled until aiHooksEnabled.
- Risks: real video tagging needs ffmpeg worker, video source access, STT service; ship image-only real tagging first; tag value normalisation; small-sample false confidence.

### Phase 5: Bleed Agent (item 6.9)
- Scope: Configure Targets (reuse Target model and /settings/targets), preferences, "Run today's report" async job, recommendation cards (budget shifts, pauses, creative swaps, projected savings), approve-to-apply through existing changeEntityAction and approval queue.
- Routes: /campaign-manager/bleed-agent; API /api/agent/runs (POST start, GET poll).
- Prisma: AgentRun (orgId, status, input, result Json, startedAt, finishedAt, error), AgentRecommendation (runId, kind, entityRef, projectedSavings, evidence Json, status PENDING|APPLIED|DISMISSED).
- Extract first: deterministic detectors src/server/agent/detectors/*.ts reusing rules conditions/metrics (zero-conversion spend, below-target ROAS, OOS-product spend from ProductInsightDaily, frequency); BullMQ AGENT queue per queues.ts.
- Ownership: single builder: src/app/(app)/campaign-manager/bleed-agent/**, src/server/agent/**, src/components/agent/**.
- Demo data: seeded waste across campaigns/products so a run yields 6-10 cards with believable totals.
- Acceptance: all numbers computed in SQL/TS, LLM only phrases (optional, cached); run is idempotent per org per day unless forced; applying a card writes audit; savings equal sum of evidence rows.
- Risks: hallucinated savings (mitigated by deterministic maths); depends on Phase 1 product data.

### Phase 6: Catalog Manager + Feed Management (item 8)
- Scope: Products table (status tabs, counts, inline edit, bulk edit, export), Catalog Configuration (image crop settings), Feed Management 3-step with logs, Title Optimisation (real Claude with approval diff), Source feed mapping (Map Attributes, Attribute Rules), Channel mapping tabs, Catalog Debugger.
- Routes: /catalog-manager/{products,configuration,feeds,feeds/[id],titles,mapping,debugger}; keep /catalog (product sets) and nest under Product Intelligence nav.
- Prisma: CatalogItemMap.platformStatus + rejectionReasons Json; ProductOverride; Feed, FeedFilter (Json), FeedMapping, AttributeRule, FeedLog, FeedParseRun (id = Parse ID); FeedAssetGroup, GeneratedTitle.
- Extract first: DataTable; push-meta/push-google refactored to read overrides + mapping (single owner, high risk); product-set evaluator reused for feed filters and asset groups.
- Ownership: A) products table + overrides src/app/(app)/catalog-manager/products/**, src/server/catalog-manager/products/**; B) feeds + mapping + debugger src/app/(app)/catalog-manager/{feeds,mapping,debugger}/**, src/server/feeds/** (debugger must use server/net-guard.ts); C) titles + AI src/app/(app)/catalog-manager/titles/**, src/server/ai/titles/**; D) push code changes src/server/productsets/push-*.ts owned by one person only, merged last.
- Demo data: platform statuses and rejection reasons on ~10% of items, a sample feed with logs, 20 AI title suggestions.
- Acceptance: status counts equal table row counts; edits apply at push time, not Shopify write-back (decision 4); debugger blocks private IPs and caps size/time; title batch never publishes without approval.
- Risks: SSRF, push code regression for existing product sets (add regression test for set sync first), real crop needs hosted images.

### Phase 7: Everything else (order of value)
1. Integrations page re-layout with Snapchat/GA4/GTM/WooCommerce/Retail coming-soon tiles + Apps panel (S-M); Notification centre polish.
2. Breakdown storage InsightBreakdown + Meta breakdown sync -> Audience Segmentation, Region Analysis, Audience Exclusion table (L); Google keyword/search-term GAQL (L).
3. Core Size Availability (needs Variant.option1..3 sync change), Omni: CAPI/EMQ simulated, Media Mix online-only, Store Report via CSV import, Offline Audiences locked stub.
4. Catalog Automation: asset library gaps (search, Platform/My scope, 50MB), then overlay compositor (sharp/satori, render queue, CreditLedger) and dynamic price overlays; AI Image Creator as Coming Soon.
5. WhatsApp, report currency/FX, ad text rotation, brand logo overlay, MOF/OMNI reports (need GA4/offline).
6. PPM Agent stub and Creative Agent real (after AI Hooks).
Each gets its own disjoint folder under its module route; demo data and acceptance written at kickoff.

## 5. Honest risks and what must be mocked
- Not obtainable without credentials or approvals: Meta CAPI/EMQ (dataset quality API, scopes, needs real pixel), offline events/store visits (Meta/Google store-visit eligibility and thresholds), GA4 Data API (Google OAuth scope verification), WhatsApp Business API (provider, template approval, opt-in), Snapchat Marketing API, any POS/retail data, Meta product-level breakdown on non-catalog ads. Mock all behind service interfaces (src/server/<domain>/provider.ts with sample and live implementations), always show the Sample badge outside demo mode.
- Numbers may not reconcile with Ads Manager: attribution windows are stored once in InsightDaily; allocated product spend is an estimate; label as such.
- AI: no LLM exists today. Costs are small if deterministic-first: title rewrite about pennies per 1000 products, image tagging cents per creative (cached forever), Creative Agent cents per week. Latency 5-60s means every AI call is an async job with polling. Needs per-org budget caps, usage ledger, structured JSON output, prompt caching, human approval before anything publishes. Claude does not take audio or generate images: video tagging needs STT + ffmpeg (non-serverless worker); AI Image Creator needs a separate vendor, so stub it.
- Writes to live ad accounts (budget changes, exclusions, bulk edits, audience exclusion) are the highest-impact risk: default to approval, dry-run, rate-limit handling, per-row results, audit logging.
- Shared-file collisions: nav.ts, schema.prisma, rules engine, push code, Shopify connector. Single owner and ordered migrations; do not run Phase 0 concurrently with the auth/setup workflow.
- Scale: product tables (5k+ rows) need server-side pagination/sort; ProductInsightDaily grows fast (add indexes on org+date+product, retention).
- Revenue-changing settings (Order sales-channel exclusion) alter every dashboard; gate with banner.
- Real overlay rendering needs sharp/satori on the host (Windows build quirks), public CDN URLs and idempotent credit debits.

## 6. Decisions the user must make
1. Build inside AdPilot (recommended: reuse auth, connectors, rules, reports) or a separate app? Separate loses about 60% of reusable code.
2. Branding/name: keep AdPilot India, or rename to the PPM positioning? Spec's "Adyogi/BigAtom" must not appear in UI or copy.
3. AI provider and key: Anthropic (recommended, ANTHROPIC_API_KEY) and monthly cost cap per org; who provides it, and whether sending creative images to a third party is acceptable.
4. Catalog edits: apply as overrides at push time (recommended) or write back to Shopify (needs write scopes)?
5. Product spend source for Meta: true product_id breakdown only on catalog ads, or allocate for others (labelled)?
6. Definitions: quadrant thresholds, "wasted spend", catalog vs non-catalog ad, Custom/Smart/Dynamic ad mapping, out-of-stock (any vs all variants).
7. Which parts to defer or stub permanently: WhatsApp, Snapchat, GA4/MOF, Store Report/offline, CAPI live, overlay compositor, AI Image Creator, AdSet/Ad standalone creation. Recommendation: stub all of these in Phase 7 and ship Phases 1-6 first.
8. Credits/billing model for Consumed Credits (plan, pricing, provider) or display-only for now?
9. Ship order: confirm product-level data (Phase 0) before any UI, and whether to wait for the auth/setup workflow to land before touching shell files.
