# Meta Marketing API - advanced builder fact sheet (checked 2026-12-06)

Legend: [V] = read on developers.facebook.com in this run. [K] = from prior knowledge, NOT re-verified (also listed under UNVERIFIED).

## 0. Versions
- [V] Changelog page lists latest = v26.0 (released 2026-07-29). Docs pages themselves already show v27.0 examples and say "v27.0 and later" for breaking changes, so v27.0 exists/is current; the changelog table was stale or cached.
- [V] Expiry: v21.0 -> 2027-01-21 (about 6 weeks away: the code default META_API_VERSION=v21.0 MUST be bumped), v22.0 -> 2027-05-20, v23.0 -> 2027-10-08, v24.0 -> 2028-02-18, v25.0 -> 2028-07-29.
- Recommendation: default to v25.0 or v26.0; test v27.0 before adopting because of the breaking changes below.
- [V] v27.0 breaking: `lookalike_spec.country`/`location_spec` rejected (set location on ad set instead; ad set with no location targeting errors). Required in v26.0 and earlier. Legacy `POST /{catalog_id}/batch` unavailable in v27+ (use `/items_batch`).

## 1. Custom Audiences
### 1a. Customer list
Create: `POST https://graph.facebook.com/{v}/act_{AD_ACCOUNT_ID}/customaudiences`
| Field | Notes |
|---|---|
| name, description | strings |
| subtype | `CUSTOM` |
| customer_file_source | [V] `USER_PROVIDED_ONLY` / `PARTNER_PROVIDED_ONLY` / `BOTH_USER_AND_PARTNER_PROVIDED` (required for customer lists) |
| audience_labels | [V] optional array e.g. HIGH_VALUE_CUSTOMERS, GENERAL_CUSTOMERS, QUALIFIED_LEADS, AT_RISK |

Add users: `POST /{audience_id}/users`
```json
{
  "session": {"session_id": 9876543210, "batch_seq": 1, "last_batch_flag": true, "estimated_num_total": 20000},
  "payload": {"schema": ["EMAIL","PHONE","FN","LN","CT","ST","ZIP","COUNTRY"], "data": [["<sha256>","<sha256>","<sha256>","<sha256>","<sha256>","<sha256>","<sha256>","<sha256>"]]}
}
```
- [V] session_id: positive 64-bit int you generate, unique per ad account; batch_seq starts at 1 and increments; last_batch_flag=true on final batch, else session auto-ends 90 min after first batch.
- [V] Max 10,000 rows per request. Response: audience_id, session_id, num_received, num_invalid_entries, invalid_entry_samples (up to 100).
- [V] Schema keys: EMAIL, PHONE, GEN, DOBY, DOBM, DOBD, LN, FN, FI, CT, ST, ZIP, COUNTRY, MADID, EXTERN_ID, PAGEUID, DATA_PROCESSING_OPTIONS(+_COUNTRY/_STATE). Note: the key is GEN (not GENDER).
- [V] SHA-256 lowercase hex, required for all except EXTERN_ID, app user IDs, PSID, MADID (MADID: lowercase, keep hyphens, unhashed).
- Normalisation [V]: EMAIL trim+lowercase; PHONE strip symbols/letters/leading zeros and include country code (prefix if COUNTRY not given); GEN m|f; DOBY YYYY / DOBM MM / DOBD DD; FN/LN lowercase no punctuation; ST 2-char lowercase code; ZIP lowercase no spaces; COUNTRY lowercase ISO alpha-2 (`in`).
- India phone (derived): 10-digit mobile `98765 43210` or `09876543210` or `+91 98765-43210` -> `919876543210` (digits only, no +, no leading zeros, prefix 91), then SHA-256. Hash example for email in docs: sha256("mary@example.com") = f1904cf1...bb79.
- Remove: `DELETE /{audience_id}/users` (same payload; hashed or EXTERN_ID). [V] can fail if ad account not owned by a business portfolio or terms not accepted.
- Replace: `POST /{audience_id}/usersreplace` [V]: same session payload; wipes then reloads; needs subtype CUSTOM, <100M users, operation_status Normal, no value/non-value mixing; session must finish in 90 min; error code 2650.
- [V] Terms: Custom Audience Terms must be accepted by the business in Ads Manager (one-time, UI); otherwise error `200 / subcode 1870090`. Cannot be accepted via API [K].
- [V] Limits per account: 500 customer-file audiences, 10,000 website, 200 app, 500 lookalikes. Changes can take up to 24h. File audiences unused in active ad sets >2 years flagged for deletion.
- [V] From 2025-09-02 audiences implying health/financial status get operation_status 471 (flagged).
- Minimum size/match rate [K]: ~100 matched users needed to be usable; typical match 30-70%; more keys = higher match.
- Polling: `GET /{audience_id}?fields=approximate_count_lower_bound,approximate_count_upper_bound,delivery_status,operation_status` (fields [K]). delivery_status code 200 = ready [V]; operation_status 450 inactive (90d unused), 100 expiring, 471 flagged [V].

### 1b. Website (Pixel)
`POST /act_{id}/customaudiences` with name, `rule` (JSON string), `prefill`, `retention_days`.
```json
{"inclusions":{"operator":"or","rules":[{"event_sources":[{"id":"<PIXEL_ID>","type":"pixel"}],"retention_seconds":2592000,
 "filter":{"operator":"and","filters":[{"field":"url","operator":"i_contains","value":"/product"}]}}]}}
```
- [V] filter fields `url`, `event`, etc.; operators like `i_contains`, `eq`. Exclusions use an `exclusions` block (same shape) [K].
- [V] prefill default true, max 180 days. retention_days doc range 1-180, but FAQ says 365: CONFLICT (UNVERIFIED). Use <=180.
- Event-based rule example [K]: filter `{"field":"event","operator":"eq","value":"AddToCart"}` combined with url/param filters.

### 1c. Engagement [K - 404 on reference page]
Rule uses `event_sources` types `page`, `ig_business`, `video`/`ig_lead_generation`... Example: `{"inclusions":{"operator":"or","rules":[{"event_sources":[{"type":"ig_business","id":"<IG_ID>"}],"retention_seconds":7776000,"filter":{"operator":"and","filters":[{"field":"event","operator":"eq","value":"ig_business_profile_all"}]}}]}}`. Page events: `page_engaged`, `page_visited`, `page_messaged`, `page_cta_clicked`, `page_or_post_engaged`; video: `video_watched` thresholds (`video_view_3s`/`10s`/`25|50|75|95_percent`); lead form: `lead_generation_opened|submitted`. Exact strings UNVERIFIED. Max retention 365d for engagement [K].

### 1d. App activity: `event_sources` type `app`; limit 200/account [V]. Only if app promotion needed.

### 1e. Catalog / product (DPA) audiences
- Pixel-based "viewed/added but not purchased": `POST /act_{id}/customaudiences` with `product_set_id` plus `inclusions`/`exclusions` rules on pixel events [K]:
 inclusions event `ViewContent` retention 14-30d; exclusions event `Purchase`. Create via `customaudiences` with `subtype: CUSTOM`, `rule`, `prefill: true`, `pixel_id`.
- [V-NEGATIVE] docs fetched did not cover content_ids/retailer_id rules.
- Matching rule [K, well documented historically]: Pixel `content_ids` (or app `fb_content_id`) MUST equal the catalog item `id` (shown as retailer_id in the product API); else DPA cannot match events to products. `content_type` = `product` (ids) or `product_group` (item_group_id).

## 2. Lookalikes
`POST /act_{id}/customaudiences`
```json
{"name":"LAL IN 1% - buyers","subtype":"LOOKALIKE","origin_audience_id":"<ID>",
 "lookalike_spec":"{\"type\":\"similarity\",\"country\":\"IN\",\"ratio\":0.01,\"starting_ratio\":0}"}
```
- [V] type similarity (top 1%) or reach (top 5%); OR `ratio` 0.01-0.20 step 0.01; `starting_ratio` < ratio (creates band, e.g. 0.01-0.02). Set `type` or `ratio`.
- [V] country/location_spec: required <=v26.0 (`"country":"IN"`), REJECTED >=v27.0. `allow_international_seeds` bool default false.
- [V] Seed min 100 people (custom audience), same country; campaign-conversion seed `origin_ids` + `conversion_type: campaign_conversions` min 100 (200+ recommended; up to 180d); page fans `page_id` + `conversion_type: page_like`. Recommended seed 1,000-50,000 [K].
- [V] Readiness: delivery_status code 200 ready; creation takes ~1-6h (docs inconsistent: 1h vs 1-6h); approximate_count returns -1 for new LALs. Seed with op status 471 cannot be used.
- Multiple ratios: create one audience per ratio/band (each counts toward 500 limit).
- Value-based LAL [K]: customer list with `LOOKALIKE_VALUE` column (schema key) uploaded; `subtype CUSTOM` w/ value column; then lookalike_spec ratio. UNVERIFIED ("Not covered" in fetched page).
- Size estimate: `GET /act_{id}/delivery_estimate?targeting_spec=...&optimization_goal=...` and `/act_{id}/reachestimate` (deprecated-ish) [K].

## 3. Saved audiences / targeting
- `GET /search?type=adinterest&q=yoga` ; `type=adinterestsuggestion&interest_list=["Yoga"]`; `type=adgeolocation&q=Mumbai&location_types=["city","region","country"]&country_code=IN`; `type=adlanguage&q=Hindi`; `type=adworkemployer`; `GET /act_{id}/targetingbrowse` (replaces adTargetingCategory for behaviors/demographics) [K, all UNVERIFIED].
- targeting_spec skeleton [K]:
```json
{"geo_locations":{"countries":["IN"],"regions":[{"key":"1749"}],"cities":[{"key":"2490299","radius":17,"distance_unit":"kilometer"}],"location_types":["home","recent"]},
 "age_min":22,"age_max":45,"genders":[1],"locales":[46],
 "custom_audiences":[{"id":"..."}],"excluded_custom_audiences":[{"id":"..."}],
 "flexible_spec":[{"interests":[{"id":"6003...","name":"Yoga"}]}],"exclusions":{"interests":[]},
 "publisher_platforms":["facebook","instagram"],"facebook_positions":["feed","story","reels"],"instagram_positions":["stream","story","reels","explore"],
 "device_platforms":["mobile"],"user_os":["Android"],
 "targeting_automation":{"advantage_audience":1}}
```
- Advantage+ audience [K]: custom audiences/lookalikes/interests become suggestions; hard limits only age_min (>=18? ) , geo, excluded audiences (and age max with ceilings). Under advantage_audience=1 `age_max` ignored/must be 65 [K]. UNVERIFIED.
- Language ids [K]: English (All) 6, Hindi 46? (verify via /search adlanguage). UNVERIFIED.
- Mixed special_ad_categories (CREDIT/EMPLOYMENT/HOUSING/ISSUES_ELECTIONS_POLITICS) restrict age/gender/ZIP/lookalike [K].

## 4. Campaign / ad set advanced
- Objectives [K]: OUTCOME_AWARENESS, OUTCOME_TRAFFIC, OUTCOME_ENGAGEMENT, OUTCOME_LEADS, OUTCOME_SALES, OUTCOME_APP_PROMOTION.
- Sales combos [K]: OFFSITE_CONVERSIONS + promoted_object `{pixel_id, custom_event_type: PURCHASE}`; VALUE (same + roas); LANDING_PAGE_VIEWS, LINK_CLICKS (no promoted_object needed); IMPRESSIONS/REACH (awareness). Catalog sales: promoted_object `{product_set_id}` (+ pixel_id/custom_event_type).
- attribution_spec [K]: `[{"event_type":"CLICK_THROUGH","window_days":7},{"event_type":"VIEW_THROUGH","window_days":1}]`; 1d_ev (engaged view) also exists.
- Bid strategies [V]: LOWEST_COST_WITHOUT_CAP; COST_CAP (needs bid_amount; billing_event IMPRESSIONS; standard pacing); LOWEST_COST_WITH_BID_CAP (bid_amount = max bid); LOWEST_COST_WITH_MIN_ROAS (no bid_amount; optimization_goal must be VALUE; account must be eligible). `bid_constraints:{"roas_average_floor":15000}` = 1.5 ROAS (x10,000; valid 100-10,000,000) [V]. bid_amount in minor units (paise for INR) [V-implied]. iOS14.5 cost cap/min ROAS duration >= 3 days [V]. target_cost deprecated since v9 [V].
- Dayparting [K]: `adset_schedule:[{"start_minute":540,"end_minute":1260,"days":[1,2,3],"timezone_type":"ADVERTISER"}]`, requires `lifetime_budget` and `pacing_type:["day_parting"]`.
- Frequency caps [K]: `frequency_control_specs:[{"event":"IMPRESSIONS","interval_days":7,"max_frequency":3}]` for REACH goal only.
- INR minimums [K, UNVERIFIED]: roughly daily budget >= Rs 90-ish for link clicks/impressions (account-specific); read `GET /act_{id}?fields=min_daily_budget` and `/{adset}` `min_budget` via `GET /act_{id}/minimum_budgets` for exact. Amounts are paise (x100). 
- Placements enums [K]: facebook: feed, right_hand_column, marketplace, video_feeds, story, search, instream_video, facebook_reels; instagram: stream, story, explore, reels, shop, profile_feed; audience_network: classic, rewarded_video; messenger: messenger_home, sponsored_messages, story.
- Dynamic creative [K]: ad set `is_dynamic_creative:true`; creative `asset_feed_spec` {images, videos, bodies, titles, descriptions, link_urls, call_to_action_types, ad_formats}.
- Advantage+ creative opt-outs [K]: `degrees_of_freedom_spec.creative_features_spec` with per-feature `enroll_status: OPT_OUT|OPT_IN` (standard_enhancements, image_brightness_and_contrast, text_optimizations, etc.). UNVERIFIED names; v22+ changed `standard_enhancements` handling.
- special_ad_categories: array required on campaign creation (use `[]` or `["NONE"]`) [K]. spend_cap on campaign, `daily_spend_limit` etc [K].
- UTM: creative `url_tags` e.g. `utm_source=facebook&utm_campaign={{campaign.name}}&utm_content={{ad.id}}` [K].
- Custom conversions: `POST /act_{id}/customconversions` {name, pixel_id, rule, default_conversion_value, custom_event_type} [K].

## 5. Catalog & product push
- `POST /{catalog_id}/items_batch` [V endpoint]; poll `GET /{catalog_id}/check_batch_request_status?handle=...` (response has `handles` array) [V]. Body fields [K]:
```json
{"item_type":"PRODUCT_ITEM","allow_upsert":true,"requests":[
 {"method":"UPDATE","data":{"id":"SKU123","title":"Cotton Kurta","description":"...","availability":"in stock","condition":"new","price":"1299 INR","link":"https://shop.in/p/1","image_link":"https://shop.in/i/1.jpg","brand":"Acme","sale_price":"999 INR","custom_label_0":"bestseller","item_group_id":"G1","color":"blue","size":"M","gender":"female","age_group":"adult","google_product_category":"1604","inventory":42}}]}
```
- [K] methods CREATE|UPDATE|DELETE (DELETE needs only id); 5,000 items/request max, <3,000 recommended; availability: in stock, out of stock, preorder, available for order, discontinued; price format "1299 INR" (number + ISO code, also "1,299.00 INR" accepted); `retailer_id` == `id`. In newer versions fields may be wrapped as `data` with `item_type` required (verify). Legacy `/batch` removed v27 [V].
- Feeds [K]: `POST /{catalog_id}/product_feeds` {name, schedule{url,interval,hour}}; manual: `POST /{feed_id}/uploads` (file or url). Errors via `GET /{upload_id}/errors`.
- Product sets [K]: `POST /{catalog_id}/product_sets` {name, filter:`{"product_type":{"i_contains":"shoes"}}`, or `{"retailer_id":{"is_any":["A","B"]}}`, `{"brand":{"eq":"X"}}`, `{"price":{"gte":50000}}` (minor units), `{"custom_label_0":{"eq":"x"}}`, `{"availability":{"eq":"in stock"}}`; combine with `{"and":[...]}`/`{"or":[...]}`}. Filter limit 500 KiB [from task, UNVERIFIED].
- List: `GET /{catalog_id}/products?fields=id,retailer_id,name,availability,review_status,review_rejection_reasons&filter={...}` [K]. Diagnostics: `GET /{catalog_id}/diagnostics` [K].
- Catalog creation: `POST /{business_id}/owned_product_catalogs` {name, vertical:"commerce"}; link pixel: `POST /{catalog_id}/external_event_sources` {external_event_sources:[pixel_id]}; assign users via `/{catalog_id}/assigned_users` [K].
- Advantage+ catalog ads creative [K]: `object_story_spec.template_data` {message, link, name:"{{product.name}}", description:"{{product.price}}", call_to_action, multi_share_end_card} + `product_set_id` on creative; ad set promoted_object `{product_set_id,...}`.
- DPA retargeting: audiences on pixel events ViewContent / AddToCart / Purchase with content_ids == catalog id/retailer_id.

## 6. Permissions [K]
| Call | Permission |
|---|---|
| customaudiences, ads, adsets, campaigns create | ads_management |
| reads, delivery_estimate, insights, targeting search | ads_read |
| catalogs (items_batch, feeds, product_sets, owned_product_catalogs) | catalog_management + business_management |
| pixel/external_event_sources assign | ads_management + business_management |
Standard Access is sufficient for your own ad accounts/business (Advanced Access/App Review only for managing other businesses' assets at scale); a role on the ad account and catalog (assigned user) is required. Rate limits: ads management throttled by business-use-case score (check `X-Business-Use-Case-Usage` header); custom audience calls share this; error codes 17/80004 (rate limit), 4, 613 [K].

## UNVERIFIED (explicitly)
Engagement rule event strings; value-based lookalike mechanics; retention 180 vs 365 conflict; Advantage+ audience constraint details; INR minimum budget numbers; language ids; items_batch body details/limits (5000/3000), availability enums; product set filter syntax and 500 KiB; asset_feed_spec and creative_features_spec names; rate limit numbers; placement enums; permission matrix; whether v27.0 is GA (docs reference it, changelog lists v26.0 as latest).

## Verified by builder (Meta connector, 2026-12-06)
- [V] Customer-list normalisation table re-read on developers.facebook.com custom-audiences guide: FN/LN lowercase a-z no punctuation; CT lowercase no punctuation/whitespace; ST non-US lowercase no whitespace; ZIP lowercase no whitespace; PHONE strip symbols/letters/leading zeros + country code; COUNTRY lowercase alpha-2; GEN m/f; all SHA-256 hex. Docs vectors sha256("mary@example.com") and sha256("15559876543") are asserted in src/connectors/meta/studio/hash.test.ts.
- Still UNVERIFIED (coded defensively, friendly error on failure): engagement rule event strings (esp. Instagram messaged/saved/follower, video percent events), catalog-audience rule via event_sources type "catalog" + product_set_id, delivery_estimate field names (estimate_mau_* vs users_*), /{catalog}/diagnostics shape, check_batch_request_status field names, name filter on /products, messenger "inbox" -> messenger_home, minimum daily budget in INR (we hard-block <Rs 50, warn <Rs 200).
- DELETE calls use Graph's method=delete override on POST (client.ts has no DELETE verb).
- MetaApiError now carries error_subcode (1870090 = Custom Audience Terms not accepted).
