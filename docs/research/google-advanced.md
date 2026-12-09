# Google Ads API + Merchant API fact sheet (AdPilot India)
Compiled 2026-12-06. VERIFIED = read on developers.google.com this session. Everything else is from prior knowledge and is listed under UNVERIFIED; re-check before coding.

## 0. Versions (VERIFIED)
- Google Ads API latest: **v26.2** (released 2026-11-11, minor, no breaking changes). Major v26 released 2026-10-14. Repo default `v22` is stale. Check the "Deprecation and sunset timetable" page (dates not read) and bump GOOGLE_ADS_API_VERSION.
- v26 breaking changes: Local Services PMax needs `country_code`; `enhanced_conversions_for_leads_enabled` removed (use `ConversionTrackingSetting.enablement_setting`); hotel bid-modifier fields renamed to vertical-agnostic (`DateSelectionType`).
- `contains_eu_political_advertising`: in v26 became optional for some campaigns that do not target EU locations (new and existing). For India-only campaigns set it anyway: `DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING` (enum name UNVERIFIED).
- Merchant API: `ProductInput` handles insert/patch/delete; `Product` is read-only (get/list). Insert only works on data sources of type API, so create an API data source in Merchant Center first (VERIFIED). Docs index: https://developers.google.com/merchant/api/llms.txt

## 1. Search campaign structure (all UNVERIFIED)
REST: `POST https://googleads.googleapis.com/v26/customers/{cid}/googleAds:mutate` (generic) or per-service `/campaignBudgets:mutate`, `/campaigns:mutate`, `/adGroups:mutate`, `/adGroupCriteria:mutate`, `/adGroupAds:mutate`, `/campaignCriteria:mutate`, `/assets:mutate`, `/campaignAssets:mutate`, `/adGroupAssets:mutate`, `/sharedSets:mutate`, `/sharedCriteria:mutate`, `/campaignSharedSets:mutate`, `/biddingStrategies:mutate`.
Headers: `Authorization: Bearer`, `developer-token`, `login-customer-id` (MCC).
Body flags: `validateOnly: true` (dry run, nothing persisted, errors returned), `partialFailure: true`, `responseContentType`. Use temp negative IDs (`customers/1/campaigns/-1`) to chain creates.

Order: budget, campaign, campaign criteria, ad groups, keywords, RSA, assets and links.
- campaign_budget: `name`, `amount_micros` (INR micros), `delivery_method STANDARD`, `explicitly_shared false`.
- campaign: `name`, `status PAUSED`, `advertising_channel_type SEARCH`, `campaign_budget`, `network_settings{target_google_search, target_search_network, target_partner_search_network, target_content_network:false}`, `geo_target_type_setting{positive_geo_target_type PRESENCE|PRESENCE_OR_INTEREST, negative_geo_target_type PRESENCE}`, `start_date`/`end_date`, `tracking_url_template`, `final_url_suffix`, `contains_eu_political_advertising`.
- Bidding (oneof): `maximize_conversions{target_cpa_micros}`, `maximize_conversion_value{target_roas}`, `manual_cpc{enhanced_cpc_enabled}` (ECPC being phased out; avoid), `target_impression_share{location TOP_OF_PAGE|ABSOLUTE_TOP_OF_PAGE|ANYWHERE_ON_PAGE, location_fraction_micros, cpc_bid_ceiling_micros}`, `target_spend` (max clicks), or `bidding_strategy` (portfolio resource name).
- Campaign criteria: `location{geo_target_constant}` (+`negative`), `proximity{geo_point, radius, radius_units}`, `language{language_constant}`, `ad_schedule{day_of_week,start_hour,start_minute,end_hour,end_minute}`+`bid_modifier`, `device{type MOBILE|DESKTOP|TABLET}`+`bid_modifier`, audience criteria (`user_list`, `user_interest`, `custom_audience`, `combined_audience`; observation by default on Search, targeting via `targeting_setting` bid_only=false), `keyword{text,match_type}`+`negative:true` for campaign negatives.
- Geo lookup: `geoTargetConstants:suggest` (locale, countryCode IN, locationNames). India country 2356. States/cities have their own constant IDs from suggest.
- Shared negatives: `SharedSet{type NEGATIVE_KEYWORDS}`, `SharedCriterion{keyword}`, `CampaignSharedSet`.
- Ad group: `type SEARCH_STANDARD`, `cpc_bid_micros`, `status`, `ad_rotation_mode`.
- Keywords: `AdGroupCriterion{ad_group,status,keyword{text,match_type BROAD|PHRASE|EXACT},negative,cpc_bid_micros,final_urls}`. Max 80 chars, 10 words.
- RSA: `AdGroupAd.ad{final_urls,path1<=15,path2<=15,final_url_suffix,tracking_url_template,responsive_search_ad{headlines[{text<=30,pinned_field HEADLINE_1..3}],descriptions[{text<=90,pinned_field DESCRIPTION_1..2}]}}`. 3-15 headlines, 2-4 descriptions. `ad_strength` read-only (PENDING, POOR, AVERAGE, GOOD, EXCELLENT).
- Insertion: `{KeyWord:Default}`, `{LOCATION(City):Default}`.
- DSA: ad group `SEARCH_DYNAMIC_ADS`, `dynamic_search_ads_setting{domain_name, language_code}`, `ExpandedDynamicSearchAd{description}`. Newer AI Max status unverified.
- Assets (`assets:mutate`): sitelink (`link_text<=25`, `description1/2<=35`, final_urls), callout (`<=25`), structured snippet (header + 3-10 values <=25), call (`country_code IN`, `phone_number`), price (3-8 offerings), promotion (`promotion_target<=20`, discount, occasion), image, lead form. Link with `CampaignAsset`/`AdGroupAsset{field_type}`.

## 2. Keyword research (UNVERIFIED)
`POST https://googleads.googleapis.com/v26/customers/{cid}:generateKeywordIdeas`
```json
{"language":"languageConstants/1000","geoTargetConstants":["geoTargetConstants/2356"],
 "keywordPlanNetwork":"GOOGLE_SEARCH","pageSize":50,
 "keywordAndUrlSeed":{"url":"https://shop.example.in","keywords":["running shoes"]}}
```
Seed oneof: keyword_seed, url_seed, site_seed, keyword_and_url_seed. Response `results[].keywordIdeaMetrics{avgMonthlySearches, monthlySearchVolumes, competition, competitionIndex, lowTopOfPageBidMicros, highTopOfPageBidMicros}`, `keywordAnnotations.concepts[].conceptGroup`. India: country 2356, English 1000, Hindi 1023. Basic access believed sufficient; volumes may be ranged without spend. Group ideas by concept_group or head term, 5-20 per ad group.

## 3. Audiences (UNVERIFIED)
- Remarketing: `userLists:mutate`, `rule_based_user_list` (needs Google tag/GA4), `membership_life_span` up to 540 days.
- Customer Match: `crm_based_user_list{upload_key_type CONTACT_INFO}`, then `offlineUserDataJobs:create` (CUSTOMER_MATCH_USER_LIST), `:addOperations` (max 100k ops/request), `:run`. Normalise: trim, lowercase, strip dots for gmail; phone E.164 (+91...); SHA-256 hex. Consent `ad_user_data` / `ad_personalization` enforced for EEA/UK; send GRANTED for India as practice. Eligibility policy applies. Processing 6-48h.
- Similar audiences: sunset; do not offer.
- `audiences:mutate`, custom audiences, combined audiences. PMax signals via `AssetGroupSignal{audience | search_theme}` (hints, not limits).

## 4. PMax + Shopping (UNVERIFIED)
- PMax asset group: headlines 3-15 (<=30), long headlines 1-5 (<=90), descriptions 2-5 (<=90), images (landscape, square), logo, business name. Link via `AssetGroupAsset{field_type}`.
- `AssetGroupListingGroupFilter{type SUBDIVISION|UNIT_INCLUDED|UNIT_EXCLUDED, vertical SHOPPING, case_value{product_brand|product_category|product_item_id|product_custom_attribute|product_type}, parent_listing_group_filter}`. Create the whole tree in one mutate with temp IDs; every subdivision needs an "everything else" child.
- Standard Shopping: `shopping_setting{merchant_id, feed_label, campaign_priority 0-2, enable_local}`, ad group `SHOPPING_PRODUCT_ADS`, `AdGroupCriterion.listing_group` tree.
- Brand exclusions via brand list shared set; shape unverified.

## 5. Merchant API push (only insert-needs-API-data-source VERIFIED)
- `POST https://merchantapi.googleapis.com/products/v1/accounts/{id}/productInputs:insert?dataSource=accounts/{id}/dataSources/{ds}`; delete via `DELETE .../productInputs/{name}?dataSource=...`; read via `.../products`. v1 GA believed; verify (v1beta sunset).
- Data source create: `POST datasources/v1/accounts/{id}/dataSources` with `primaryProductDataSource{feedLabel, contentLanguage}`.
- ProductInput: `offerId, contentLanguage "en", feedLabel "IN", productAttributes{title, description, link, imageLink, availability, price{amountMicros,currencyCode "INR"}, salePrice, condition, brand, gtin, mpn, identifierExists, customLabel0-4, productTypes, googleProductCategory, shipping, itemGroupId}`. India: GST-inclusive prices, no tax config.
- Product name format `accounts/{id}/products/online~en~IN~{offerId}`.
- Status via `reports:search` on `product_view`. Latency minutes to hours. Quotas unverified.
- Prereqs: register GCP project (`developerRegistration:registerGcp`), OAuth scope `https://www.googleapis.com/auth/content`. Content API for Shopping sunset (reported 2026-08-18) so use Merchant API only.
- Shopify Google and YouTube app offerId format commonly `shopify_IN_{productId}_{variantId}` (unverified).

## 6. Reporting (UNVERIFIED)
GAQL via `POST /v26/customers/{cid}/googleAds:searchStream`: `search_term_view`, `ad_group_criterion.quality_info.quality_score/creative_quality_score/post_click_quality_score/search_predicted_ctr`, `ad_group_ad.ad_strength`, `ad_group_ad.policy_summary`. Segments: date, device, ad_network_type, day_of_week, hour. Basic developer token is enough for own accounts (daily ops cap about 15,000, unverified). `validateOnly` works for dry-run preview.

## UNVERIFIED
Everything in sections 1-6 except the facts marked VERIFIED in section 0 and the Merchant API insert and data-source note: enum names, char limits, quotas, Basic-access cap, Customer Match consent for India, similar-audiences status, Content API sunset, Merchant v1 GA, Shopify offerId format, PMax minimums, Standard Shopping future.

## Verified by builder (2026-12-06, Google connector)
VERIFIED on developers.google.com this session:
- Merchant API `POST https://merchantapi.googleapis.com/products/v1/accounts/{id}/productInputs:insert?dataSource=accounts/{id}/dataSources/{ds}`: `dataSource` is required, only API data sources accepted; insert replaces an existing input with same contentLanguage + offerId + data source.
- Merchant `ProductAttributes`: `availability` enum is UPPERCASE (`IN_STOCK`, `OUT_OF_STOCK`, `PREORDER`, `LIMITED_AVAILABILITY`, `BACKORDER`); `condition` `NEW|USED|REFURBISHED`; `gtins` is an ARRAY (max 10); `customLabel0..4`; `identifierExists` bool; `price`/`salePrice` are `Price` objects. CORRECTION to sheet: our code must send uppercase enums and `gtins[]`.
- Customer Match: SHA-256 lowercase hex of UTF-8 bytes; trim+lowercase; phone E.164 with `+`; gmail.com/googlemail.com: remove dots in username and strip from first `+`; other domains only trim+lowercase; address match needs hashed first+last name, country, postal code. Flow: create CRM user list (`crm_based_user_list.upload_key_type CONTACT_INFO`) -> create ONE OfflineUserDataJob (`CUSTOMER_MATCH_USER_LIST`, consent `ad_user_data`/`ad_personalization` in `customer_match_user_list_metadata`) -> addOperations (~10,000 ids/call recommended, hard max 100,000; max 20 ids per UserData) -> run (within 5 days) -> poll (10 min to 24 h). DENIED consent fails with `CUSTOMER_NOT_ACCEPTED_CUSTOMER_DATA_TERMS`. Do not mix create+remove in one job. Membership life span max/default 540 days. List shows 0 until 100 members; 5,000+ recommended. From 2026-04-01 accounts with no Customer Match activity (Oct 2025 to Mar 2026) get `CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE` and are pointed to the Data Manager API (not implemented; friendly message shown).
NOT verifiable (reference pages 404 or not returned): exact REST bodies for generateKeywordIdeas, geoTargetConstants:suggest, asset types, price/promotion asset enums, rule-based list items. Implemented from prior knowledge, defensively, and every failure is mapped to a plain message; confirm with a live Explorer-access account:
- generateKeywordIdeas: `POST customers/{cid}:generateKeywordIdeas`, body `language`, `geoTargetConstants[]`, `keywordPlanNetwork`, `pageSize`, one of `keywordSeed|urlSeed|keywordAndUrlSeed`; metrics under `keywordIdeaMetrics`.
- geo suggest: `POST geoTargetConstants:suggest` `{locale, countryCode, locationNames:{names}}`.
- PriceAsset type `PRODUCT_TIERS`; PromotionAsset `percentOff` in micros (1,000,000 = 1%); campaign `targetSpend` = Maximize clicks; ad schedule uses `startMinute/endMinute: ZERO`.
- Website-visitor list uses rule item `url__` CONTAINS; event-based rules are NOT implemented (clear message shown).
- Customer Match consent is sent as GRANTED: the upload screen must make the owner confirm they have the right to use the data for ads.
