# Gap 04: Catalog Automation (spec 5) + Creative Manager (spec 7) + AI feature decisions

Inspected: src/app/(app)/creatives (27-line page), src/components/creatives/* (asset-hub, uploader, aspect), src/server/creatives/* (assets, dimensions), prisma models Ad, AdCreative, CreativeAsset, AutomationRule/RuleRun, InsightDaily, nav.ts. No code matches overlay, hook, bleed or credits. No Anthropic SDK in package.json or src. No image-compositing lib (no sharp; dimensions.ts is pure header parsing).

## Existing reusable pieces
- CreativeAsset model + createAssetFromBuffer/listAssets/renameAsset/deleteAsset + AssetHub (grid/list, upload, rename, delete, usage count, aspect warnings) + storage.ts. Images <=30MB, videos <=200MB.
- Rules engine (src/server/rules: conditions, evaluate, templates; AutomationRule with PAUSE/ENABLE, scope, conditions, requireApproval, cooldown). Used for stop-loss and budget rules.
- InsightDaily (level+entity wide fact table) and the metrics engine for ad-level spend/impr/CTR/CPC/ROAS.
- UI kit: tabs, dialog, switch, badge, progress, empty-state. Demo seeders (generators-ads, seed-ads) for sample data.
- A generic shared DataTable was not confirmed; tables exist per module (merchant-manager, catalogs-hub, campaign-table). Ad lists in /meta-ads and /google-ads were not exhaustively read; check before building the Ads tab.

## Section 5: Catalog Automation

| Bullet | Status | Where / missing | Effort | Data model | Reuse | Risks |
|---|---|---|---|---|---|---|
| Overview KPIs (spend, revenue, ROAS, CTR for overlay ads) + active overlay list | MISSING | Nothing. Needs overlay-to-ad attribution | M | Overlay, OverlayAdLink (overlayId, adId or productSetId) | Metrics engine + InsightDaily rollup by linked ads | Meta cannot say which ads used an overlay unless we tag (naming/UTM/feed id). Attribution is the hard part |
| Design: Multi Image Overlays | MISSING | Needs compositor: layers (badge, frame, text) over product images per product | L | OverlayDesign (orgId, type, layers Json, canvas, status) + rendered output cache | CreativeAsset for storage/uploads | Needs server raster lib (sharp/satori); build quirks on Windows/serverless; per-product render cost |
| Design: Single Image Banners | MISSING | Static banner builder | M | OverlayDesign type=BANNER | CreativeAsset | Needs a canvas editor UI (Konva/fabric) |
| Design: Change Background Images | MISSING | Replace/remove bg per product | M (template bg) / L (auto cutout) | OverlayDesign type=BACKGROUND | CreativeAsset library for backgrounds | True bg removal needs a model/API; cost per image |
| Design: Dynamic Product Attributes (live price/discount) | MISSING | Render pipeline fed from Product/Variant price and compare-at | L | Overlay fields Json (tokens like {{price}}), CatalogItemMap link, render queue | Catalog + sync, BullMQ (queues.ts), Product/Variant, productsets | Must re-render on price change and push image_url into Meta/Google feeds; needs public hosted URLs/CDN; stale-price compliance risk |
| Design: AI Image Creator | MISSING | See AI section | M mock / L real | OverlayDesign type=AI, generation log | - | Cost, brand safety |
| Catalog Overlays list (All/Active/Paused/Schedule tabs, Create New) | MISSING | List page + status/schedule fields | M | Overlay (status DRAFT/ACTIVE/PAUSED/SCHEDULED, startsAt, endsAt, productSetId) | tabs/badge/switch; schedule via BullMQ repeatable job; scope by ProductSet | Scheduled activation must swap feed image URLs reliably |
| Consumed Credits counter | MISSING | No metering anywhere | M | CreditLedger (orgId, delta, reason, refId, createdAt), Organization.creditBalance/plan | AuditLog pattern, Progress | Idempotent debits on retried jobs; plan/pricing decision needed; no billing provider exists |
| Ads & Analytics (overlay ad reporting) | MISSING | - | M | none beyond OverlayAdLink | Report builder + metrics engine | Same attribution problem |
| Asset library: drag-drop, PNG/JPG 50MB, Platform vs My assets, searchable grid | PARTIAL | AssetHub + uploader + createAssetFromBuffer exist. Limit is 30MB images (video also allowed), not 50MB. No Platform-assets scope, no search | S-M | CreativeAsset.scope (PLATFORM/ORG) and tags; orgId is required today so a platform org or nullable orgId is needed | AssetHub directly; add search and segmented toggle | Platform stock templates need licensed seed content |

## Section 7: Creative Manager

| Bullet | Status | Where / missing | Effort | Data model | Reuse | Risks |
|---|---|---|---|---|---|---|
| Ads: Custom/Smart/Dynamic tabs, status tabs with counts, inline toggle, Bulk Create/Edit, Quick Ad Update, filters (format, duration), sort | MISSING at /creatives (page is only AssetHub). Ad, AdCreative, AdSet exist; status writes live elsewhere (meta-ads/google-ads) | M-L | Ad lacks ad type, duration, rejection/pending/archived status (EntityStatus values to verify): add Ad.adType, AdCreative.durationSec, Ad.effectiveStatus | campaign-table pattern, status-toggle actions, audit | Bulk Meta writes need rate-limit handling and per-row results; Custom/Smart/Dynamic is Adyogi-specific, define mapping (single/video, Advantage+, catalog) |
| Hook Analysis table (spend, impr, CTR and CPC on inline link; group by, sort, column picker, export) | MISSING | Needs per-ad inline-link clicks in InsightDaily (verify column; Meta field inline_link_clicks) and a hook key per ad | M | AdHook (adId, slot, value, source RULE/AI), hook slot config | Metrics engine + report export (PDF/XLSX), column picker from dashboards | With rule hooks it is just a group-by over parsed labels |
| Hook Manager: Rule Based Hooks (up to 20 slots, parse ad name/tags) | MISSING | - | M | HookSlot (orgId, slot 1..20, name, parseRule Json: delimiter/index/regex), AdHook materialized | safe-regex.ts for user regex; pure parser, easily unit tested | ReDoS (use safe-regex); inconsistent naming conventions |
| AI Hooks (dimensions, ranked tables, ROAS/ads/spend share, confidence dots, free-text dimension, sample demo, Request access) | MISSING | See AI section | L | AiHookDimension, AiHookTag (adId, dimension, value, confidence), HookAccessRequest, Organization.aiHooksEnabled | Confidence dots = pure function of n-ads and spend | Largest item; sample mode must be clearly labelled |
| Hook View | MISSING | Alternate visualization | S-M | none | dashboard chart components | - |
| Auto Price Updation toggle | MISSING | exclusions.ts / ExclusionRule exist for catalog out-of-stock exclusion; no creative-level toggle | S-M | OrgCreativeSettings (autoPriceUpdate, pauseOOS, stopLossCreative, stopLossAds, frequency) | exclusions.ts, productsets sync | Define "stale price"; depends on sync freshness |
| Pause Out-of-Stock Ads | PARTIAL | Rules engine can PAUSE but evaluates metrics, not stock; ad-to-product link only via CatalogItemMap | M | Ad to Product mapping (CatalogItemMap/ProductSet); new rule condition "linked stock = 0" | Rules engine, requireApproval | Dynamic ads link many products; define "linked" (all vs any OOS) |
| Stop Loss (Creative / Ads toggles + frequency) | PARTIAL | Stop-loss templates exist (src/server/rules/templates.ts) at ADSET level; need AD/creative scope and a toggle UI that maintains managed rules | M | AutomationRule.managedKey flag; scope level AD | Rules engine nearly all; cooldownHours as frequency | Creative-level dedupe across ads sharing a creative is new logic |
| Ad Asset Library (search, Images/Videos filter, Add Media, Create Media stub, duplicate) | PARTIAL | AssetHub covers grid/list, upload, rename, delete. Missing search, kind filter, Create Media stub, duplicate | S | none | AssetHub | Duplicate = clone row (simple) |
| Creative Agent (weekly direction, gated on AI Hooks) | MISSING | Needs AI Hooks data | M (after AI Hooks) | CreativeBrief (orgId, weekOf, content Json, model, tokens) | BullMQ weekly schedule (reports/schedule.ts pattern), notify.ts | Gate on Organization.aiHooksEnabled; explainer + CTA trivial |

## AI features: real vs mocked, recommendation

Common: no LLM client present. Add @anthropic-ai/sdk, ANTHROPIC_API_KEY in env.ts, a src/server/ai/ module with per-org budget caps, usage ledger (reuse CreditLedger), prompt caching, structured JSON output, and an isSample flag surfaced as a visible "Sample data" badge.

1. AI Hooks (flagship)
 - Real: per ad you need the media. Meta Marketing API gives AdCreative (thumbnail_url, image_url, video_id, object_story_spec, body/title), video source URLs (often restricted), and per-ad insights. Pipeline: pull creative; send images to Claude vision; for video extract frames with ffmpeg (dense in first 3s, sparse after) plus an audio transcript from a speech-to-text service (Claude has no audio input); ask Claude for structured tags across the 14 dimensions (plus a prompt per user-defined free-text dimension) with per-tag confidence. Store AiHookTag; aggregate ROAS/ads/spend share in SQL over InsightDaily; derive confidence dots from n-ads and spend, not the LLM's self-rating.
 - Cost: one tagging call per creative, cached forever (creatives are immutable). Roughly 10-30k input tokens per video creative with a small model: cents each; hundreds of creatives is tens of dollars once. Needs an ffmpeg worker (not serverless) and frame storage.
 - Risks: video source access, ffmpeg infra, tag-value normalisation (merge synonyms), small samples giving false confidence.
 - Recommend: Phase 1 ship Rule Hooks plus the AI Hooks UI on a seeded SAMPLE dataset (labelled), with Request access (HookAccessRequest row + notify.ts email). Phase 2 real image-only tagging behind aiHooksEnabled, then video frames.
2. Creative Agent: real is cheap, text-only Claude call over aggregated AI Hooks tables (top/bottom values per dimension, spend), weekly job, structured output citing rows. Cents per org per week. Build real after AI Hooks; gated; on sample data show clearly-labelled sample text.
3. Bleed Agent (spec section outside mine; inferred spend-leak detector): do not use an LLM for detection. Implement deterministic checks (zero-conversion spend, OOS-product spend, frequency, below-target ROAS) on the rules engine/metrics; optionally Claude only writes the plain-language explanation. Near-zero cost.
4. Title Optimisation: real is feasible. Claude rewrites product titles per Meta/Google feed practice (brand, attribute order, length) from Product data; batch with per-item approval (diff UI), write back via existing feed sync. About 300 tokens per product, pennies per 1000. Low risk; recommend real in phase 1-2.
5. AI Image Creator: real needs a separate image-generation vendor (Claude does not generate images); $0.02-0.08 per image, product-fidelity and IP/brand-safety risks, needs credit metering. Recommend "Coming soon" stub (spec allows it for Create Media) plus a non-generative variation generator (template/colour/overlay permutations via the compositor) labelled as variations, not AI.

## Suggested order
1. Creative Manager Ads list + automation toggles (reuse rules) (M-L).
2. Asset library gaps (S), Rule-Based Hooks + Hook Analysis (M).
3. AI Hooks sample UI + access request (M), Creative Agent gating shell.
4. Overlay compositor + dynamic price + credits (L; largest unknown; sharp + satori with a BullMQ render queue).
5. Real LLM: Title Optimisation, then AI Hooks tagging, then Creative Agent.
