# Gap analysis 02: Product Intelligence (3), Omni Analytics (4), Catalog Manager (8)

Source spec: Downloads/BUILD_INSTRUCTIONS.md. Judged against code as of this review (read-only).

## What exists that we can reuse (verified)
- **Product data**: `Product`, `Variant` (sku, inventoryQty, price, cost), `Collection`, `OrderLineItem` (productId, sku, qty, price, discount, cogs). `Product.inStockVariantPct`, `units7d/30d` are denormalised.
- **Ad metrics**: `InsightDaily` has `productExtId`, but it is only populated for Google shopping rows (`src/connectors/google/sync.ts`; demo generators set it to the variant sku for GOOGLE only). Meta has NO product-level insights (levels are CAMPAIGN/ADSET/AD; no product breakdown is pulled). This is the biggest data gap for section 3.
- **Product sets**: `ProductSet` + rule tree (`src/lib/productsets/*`, `src/server/productsets/*`, `src/components/catalog/rule-builder.tsx`, `rule-row.tsx`, `set-wizard.tsx`), push to Meta/Google (`push-meta.ts`, `push-google.ts`, `ProductSetSync`). UI at `/catalog`, `/catalog/new`, `/catalog/[id]`, plus a panel in `/meta-ads/catalogs` (`catalogs-hub.tsx`: Health/Push/Sets tabs, rejected-item diagnostics via `src/server/meta-studio/catalogs.ts`).
- **Rule engine**: `AutomationRule`/`RuleRun` (`src/server/rules/*`, `src/components/rules/rule-builder.tsx`, `runs.tsx`). Entity level is campaign/adset/ad; actions pause/enable/budget/notify; approval flow, cooldown. Not product-aware.
- **Reports**: `ReportDefinition/Schedule/Run`, kinds DSR, MOM_EXECUTIVE, PRODUCT_CREATIVE_MATRIX, CUSTOM; `src/server/reports/{build,matrix,schedule,export}`, `src/components/reports/*`, PDF/XLSX. `matrix.ts` is a product x creative matrix (can only be as good as product-level spend).
- **Metrics engine**: `src/lib/metrics/registry.ts` (store/channel-level metrics, no product dimension), custom metrics + formula editor.
- **Catalog**: `Catalog.config` Json (metaStrategy, googleDataSource, languageCode, feedLabel), `CatalogItemMap`, `ProductPushRun`.
- **Missing infra**: there is NO shared `DataTable`/`ReportView` (`src/components/ui` has badge, button, card, dialog, dropdown, input, select, switch, tabs, tooltip, skeleton only). `campaigns/campaign-table.tsx` and `reports/preview-table.tsx` are page-specific. A generic DataTable (sort, column picker, search, CSV export, sticky header) is a prerequisite (M) for everything below.
- **Nav**: `src/components/shell/nav.ts` has no Product Intelligence, Omni Analytics, Catalog Manager groups; "Catalog" = product sets only.

Legend: effort S (<1d), M (1-3d), L (>3d).

## Section 3: Product Intelligence

| Spec bullet | Status | Where / what is missing | Effort | Data model | Reuse | Risks |
|---|---|---|---|---|---|---|
| Product Analytics pivot (spend/revenue/ROAS/orders, Meta/Google split) | MISSING | No page. Revenue per product derivable from `OrderLineItem`. Spend per product only for Google (`InsightDaily.productExtId`, joined via `CatalogItemMap.retailerId` / `Variant.sku`). Meta needs `product_id` breakdown on catalog-ad insights, or allocation. | L | Add `ProductInsightDaily` (orgId, platform, productId, date, spend, impressions, clicks, purchases, value) + Meta connector pull | Metrics engine: no (no product dimension), needs new aggregate in `server/analytics`. DataTable must be built | Meta product-level spend is the crux; otherwise Meta columns are allocated/fake. Demo seed (`generators-insights.ts`) must be extended |
| "Analyze By" grouping (product/category/type/vendor/collection/size) | MISSING | Dims exist on `Product` (productType, vendor, tags, collections) | M | none beyond above | `productsets/facts.ts` already loads these dims | Collections are many-to-many: double counting, define rules |
| Search, filters, column picker, chart toggle, CSV export | MISSING | Generic DataTable absent; export infra exists in `server/reports/export` | M (incl. DataTable) | none | Export code reusable | |
| Save Report / Scheduled Reports | PARTIAL | `ReportDefinition(kind CUSTOM, config Json)`, `ReportSchedule`, `schedule-dialog.tsx`, `schedules-list.tsx`, `server/reports/cron.ts` exist; nothing wires product analytics into them | M | Add `ReportKind.PRODUCT_ANALYTICS` (config schema only) | Yes, report builder/scheduler nearly as-is | `build.ts` needs a new renderer |
| Canned reports (All Products, Top/Lagging Categories, Top/Lagging Products) | MISSING | none | S once analytics exists | none | Config presets | |
| Product Sets | DONE (dynamic) | `/catalog`, `/catalog/new`, `/catalog/[id]`, `src/lib/productsets`, `src/server/productsets`, push to Meta product sets and Google custom labels, auto-refresh, templates, preview. Static hand-picked mode not confirmed (verify `members-table.tsx`). | S to confirm/add | maybe `ProductSet.kind` | Already built | Rule fields (`lib/productsets/fields.ts`) have no performance fields (roas/spend), so hero/zero-revenue sets cannot be defined |
| Product Groups (internal, analysis only) | MISSING | `ProductSet` could double as group if flagged non-syncing | S-M | `ProductSet.purpose` or new `ProductGroup` | Rule builder + evaluator | Naming clash with sets in UI |
| Product Stoploss rule builder | MISSING | Existing rules act on campaign/adset/ad, not products. Exclusion = remove from set / custom label, which push code can do via a system "stoploss excluded" set | L | New `StoplossRule` (name, enabled, conditions + exemption conditions Json, windowDays, capPct, platform) + `StoplossRun`; or extend `AutomationRule` with PRODUCT entity and `EXCLUDE_PRODUCT` action | Rule builder UI (`rules/rule-builder.tsx`), evaluator (`server/rules/conditions.ts`) partially; BullMQ in `server/queues.ts` | Depends on product-level spend. Live ad-affecting action: keep approval default, dry run, audit log |
| Exclusion cap | MISSING | none | S | field on rule or `AppSetting` | n/a | Enforce inside run transaction |
| Exemption list | MISSING | none | S | `StoplossExemption(orgId, productId)` | product picker (`target-picker.tsx` maybe), DataTable | |
| Downloadable run log | PARTIAL | `RuleRun` + `components/rules/runs.tsx` exist for campaign rules; no export, no product runs | S-M | `StoplossRun` or reuse `RuleRun` (entityExtId = product id) | Yes | |
| Core Size Availability: Overview | MISSING | `Variant.title` + `inventoryQty`, `Product.inStockVariantPct` exist. No option/size model (Variant has only `title`) | M-L | `Variant.option1..3` + `Product.options Json` (Shopify sync change in `src/connectors/shopify`); `SizeConfig` | Dashboard card patterns; DataTable | Touches shared Shopify connector; size parsing from title is brittle |
| Core Size Availability: Configuration | MISSING | none | S-M | `AppSetting` or `SizeConfig` | forms only | |
| PPM Agent stub | MISSING | no nav entry | S | none | Nav + `ui/empty-state.tsx` | Nav is flat; needs restructure (shared file, coordinate) |

## Section 4: Omni Analytics

| Spec bullet | Status | Where / what is missing | Effort | Data model | Reuse | Risks |
|---|---|---|---|---|---|---|
| CAPI / EMQ dashboard | MISSING | No code references CAPI/EMQ/pixel (grep clean). Meta connector (`src/connectors/meta`, `src/server/connect/meta.ts`) does not read pixels or dataset quality | L real; M with simulated data | `MetaPixel` (connectionId, externalId, name, status), `PixelEventQuality` (pixelId, source WEB/OFFLINE, eventName, emqScore, coveragePct, total, fetchedAt) | Simulation pattern in `server/meta-studio/sim.ts`; Tabs/Card/Badge | Real EMQ API availability and OAuth scopes must be verified; label sample data when not live |
| Store Report | MISSING | No retail/POS entity or store mapping; `Order` has no store location | L | `RetailStore`, `StoreMapping`, `StoreDailyMetric` | DataTable (to build) | Needs real offline data source; realistically CSV import + demo seed |
| Media Mix by funnel (+ filters, store visits, online/offline ROAS) | PARTIAL (data only) | Cross-platform spend/ROAS in `server/analytics/*`, `/overview` (`dashboard/spend-mix.tsx`, `channel-table.tsx`, `filters-bar.tsx`). `SpendCategoryRule`/`spend-category.ts` classify PERFORMANCE/BRANDING/RETENTION, which is not funnel. No funnel field, no ownership, no store visits | M-L | `Campaign.funnelStage` or `CampaignFunnelRule` (clone `SpendCategoryRule`); store visits in `InsightDaily.extra` | Spend-category pattern, analytics queries, dashboard components | Store visits/offline ROAS blocked by Store Report data; ship online-only first |
| Offline Audiences locked stub | MISSING | none | S | none | `empty-state`, Badge | Nav work |

## Section 8: Catalog Manager

| Spec bullet | Status | Where / what is missing | Effort | Data model | Reuse | Risks |
|---|---|---|---|---|---|---|
| Products table (status tabs, counts, inline edit, bulk edit, filters, sort, export) | PARTIAL (data) / MISSING (UI) | No product list page. `Product.status` is Shopify status, not ad-catalog status. Disapproved data exists per item from Meta (`rejectedItemsAction`, `diagnosticsAction` in `server/meta-studio/catalogs.ts`) but is not persisted. "Excluded" depends on stoploss/set exclusions (not built) | L | `CatalogItemMap`: add `platformStatus`, `rejectionReasons Json`; `ProductOverride` for title/price/attr edits | DataTable (to build); `members-table.tsx` as precedent | Inline edit semantic undecided: overrides applied at push time (needs `push-meta.ts` support) vs Shopify write-back (needs write scope) |
| Catalog Configuration (image crop, fill vs zoom) | MISSING | `Catalog.config` Json can hold `{imageCrop:{width,height,mode}}`. `components/creatives/aspect.ts` only gives aspect hints. No image processing | M (config UI S; transform M) | none (use `Catalog.config`) | `server/storage.ts`, `api/assets` route | Real crop needs hosting transformed images and rewriting image_link in feed |
| Feed Management 3-step flow + View Logs + mapping CSV | MISSING | No generic feed ingestion; products come only from Shopify sync. `SyncRun` could back logs; `ProductPushRun` exists for pushes | L | `Feed`, `FeedFilter` Json, `FeedMapping`, `FeedLog` | Rule evaluator (`lib/productsets/evaluate.ts`) fits step 2; export infra | Heavy overlap with push-to-Meta/Google; define Feed vs Product relationship first |
| AI title optimisation (asset-group table, toggle, published count, View Analysis, Generate) | MISSING | No LLM integration in src. Group filter could reuse product-set rule tree | L | `FeedAssetGroup` (rule tree, platforms, enabled, prompt), `GeneratedTitle` (productId, original, generated, status, publishedAt) | Rule builder + evaluator; BullMQ | Needs LLM key and cost controls; approval before publish; `push-google.ts` has no title override |
| Source feed mapping: Map Attributes | MISSING | none | M | `FeedMapping` | Form UI | Depends on feed concept |
| Source feed mapping: Define Attribute Rules | MISSING | Product-set rule tree can express conditions; needs then-set-attribute outputs | M-L | `AttributeRule` (conditions Json, attribute, valueTemplate) | Rule tree, `formula-editor.tsx` | Rule precedence/conflicts; applied at push time |
| Channel feed mapping (Google, Meta tabs) | MISSING | Payloads hard-coded in `src/connectors/meta/payloads.ts`, `server/productsets/push-meta.ts`, `push-google.ts` | M-L | mapping Json per `Catalog` (`Catalog.config`) | `Catalog` is already per platform | Changes shared push code used by product-set sync |
| Catalog Debugger (URL/feed, Parse ID) | MISSING | none | M | `FeedParseRun` (id = Parse ID, url, result Json) | `server/net-guard.ts` (required), `safe-regex.ts` | SSRF, response size limits, timeouts |

## Cross-cutting recommendations
1. Build a generic `<DataTable>`/`<ReportView>` first; nothing in these sections can start without it.
2. Decide the product-level spend source early (Meta `product_id` breakdown vs allocation); it gates Product Analytics, Stoploss, Quadrants and the Products-table Excluded status.
3. Add nav groups in `shell/nav.ts`; coordinate with the workflow editing shell/auth.
4. Mock-first: demo seed needs product-level insights, pixel/EMQ samples, store data, labelled as sample (`demo/demo-badge.tsx`).
5. Order: DataTable, product insights + Product Analytics, Stoploss, Products table, Feed/Title optimisation, CAPI/Media Mix stubs, Store Report/Size.
6. Completeness: about 1 of 28 bullets done (Product Sets), 2 partial plumbing (scheduled reports, run log), rest missing.
