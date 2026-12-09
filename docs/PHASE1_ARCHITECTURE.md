# AdPilot India — Phase 1: Architecture

D2C performance-marketing command center for Indian Shopify brands.
Shopify + Meta Ads + Google Ads in one app. **Goal: connect in 3 clicks, understand it in 3 seconds.**

---

## 0. Product principles (what makes it "easy" and "for India")

### Ease of use
| Principle | How it shows up |
|---|---|
| **One-click connect** | Three big buttons: *Connect Shopify / Meta / Google*. Each is a single OAuth redirect. After consent we auto-discover ad accounts, pixels, catalogs, Merchant Center, and pick sensible defaults. No copy-pasting IDs or API keys. |
| **Setup checklist, not a manual** | Onboarding = 4 steps with progress bar: Connect → Confirm defaults → First sync (live progress) → See dashboard. Under 5 minutes. |
| **Simple mode / Pro mode** | Simple (default): 6 KPI cards, plain-English labels ("Money in vs money spent"), one-click templates. Pro: formula editor, raw rules, bulk grids. Toggle in header. |
| **Templates over blank pages** | Campaign wizard starts from presets ("Sale launch", "Bestsellers catalog", "Retarget cart abandoners"). Rules start from presets ("Pause losers", "Scale winners"). |
| **Smart defaults** | Auto-exclude test/draft/cancelled orders. Auto-tag campaigns Performance/Branding by name (`brand`, `awareness`, `reach`, `video views` → Branding). User can override. |
| **Plain-language alerts** | "Meta spend is ₹42,000 but ROAS fell to 1.4 — pause 2 ad sets?" with a single Approve button. |
| **Health banner** | If a token expires or a sync fails, a banner with a one-click *Reconnect*. |

### India-specific
| Topic | Design decision |
|---|---|
| Currency | `INR` default; display in lakh/crore (`₹12.4L`, `₹1.2Cr`) with toggle to western grouping. Currency stored per org, multi-currency ad accounts converted at daily rate. |
| Timezone | `Asia/Kolkata` default; all "days" bucketed in org TZ, not UTC (critical for midnight-IST reporting vs Meta/Google account TZ). |
| **COD vs Prepaid** | First-class order field `paymentMode`. Dashboard split: COD %, Prepaid %, and **COD-adjusted ROAS**. |
| **RTO / returns** | Track `rtoStatus` (Return-to-Origin) and RTO %. "Net-of-RTO Sales" and "Delivered ROAS" metrics built in (very different from checkout ROAS in India). |
| GST | Store `taxAmount`; metrics can be computed GST-inclusive or exclusive (toggle). Meta/Google spend shown with and without 18% GST. |
| Geography | Pincode → state/city rollup; "ROAS by state" and Tier-1/2/3 city view. |
| Festive calendar | Built-in event markers (Diwali, Big Billion Days window, EOSS, Republic Day, Raksha Bandhan, etc.) on charts; pacing targets by season. |
| FY | Optional April–March fiscal year in MoM/YoY reports. |
| Messaging | Future hook: WhatsApp (Meta Cloud API) for alert delivery + abandoned-cart; v1 ships email + Slack-style webhook alerts. |
| Compliance | Data stored with India region option (AWS ap-south-1 / Supabase Mumbai) — DPDP Act friendly; PII (customer email/phone) hashed by default, raw storage opt-in. |

---

## 1. System architecture (text diagram)

```
                          ┌─────────────────────────────────────────────┐
                          │                  BROWSER                      │
                          │  Next.js App Router · Tailwind · shadcn/ui    │
                          │  TanStack Table · Recharts · dnd-kit          │
                          └───────────────┬───────────────────────────────┘
                                          │ RSC / Server Actions / tRPC-style route handlers
                          ┌───────────────▼───────────────────────────────┐
                          │        NEXT.JS APP (Vercel / Node container)   │
                          │                                                │
                          │  /app            UI routes (RSC)               │
                          │  /api/auth/*     Auth.js (login, sessions)     │
                          │  /api/connect/*  1-click OAuth start+callback  │
                          │  /api/webhooks/* Shopify / Meta (HMAC verify)  │
                          │  /api/cron/*     Scheduler pings (secured)     │
                          │                                                │
                          │  Domain services (src/server/*)                │
                          │   ├─ connections   (token vault, refresh)      │
                          │   ├─ analytics     (metrics, formula engine)   │
                          │   ├─ catalog       (product sets, sync)        │
                          │   ├─ campaigns     (launcher, bulk edit)       │
                          │   ├─ rules         (automation engine)         │
                          │   └─ reports       (DSR, MoM, exports)         │
                          └──────┬─────────────────────────┬───────────────┘
                                 │ Prisma                  │ enqueue
                    ┌────────────▼───────────┐   ┌─────────▼──────────────┐
                    │  PostgreSQL (Mumbai)   │   │  Redis (BullMQ queues) │
                    │  tenants, facts,       │   │  sync · webhook ·      │
                    │  encrypted tokens      │   │  rules · reports ·     │
                    └────────────▲───────────┘   │  catalog-push          │
                                 │               └─────────┬──────────────┘
                                 │                         │ consume
                          ┌──────┴─────────────────────────▼───────────────┐
                          │          WORKER PROCESS (Node, separate)        │
                          │  Rate-limit-aware queues (per-platform token    │
                          │  bucket) · retries w/ exponential backoff ·     │
                          │  idempotent upserts · dead-letter queue         │
                          │                                                 │
                          │  Connectors (src/connectors/*)                  │
                          │   ├─ shopify  → Admin GraphQL (+bulk operations)│
                          │   ├─ meta     → Marketing API (Graph v21+)      │
                          │   └─ google   → Ads API (GAQL) + Merchant API   │
                          └──────┬──────────────┬──────────────┬────────────┘
                                 │              │              │
                          ┌──────▼─────┐ ┌──────▼──────┐ ┌─────▼────────┐
                          │  Shopify   │ │  Meta       │ │ Google Ads + │
                          │  Admin API │ │  Marketing  │ │ Merchant Ctr │
                          └────────────┘ └─────────────┘ └──────────────┘

 Outbound: Resend (email digests) · S3/R2 (creative assets, report files) · Google Sheets API (optional)
```

### Key flows

**One-click connect**
```
User clicks "Connect Meta"
  → GET /api/connect/meta/start   (creates signed `state`, stores nonce)
  → Facebook Login for Business consent
  → GET /api/connect/meta/callback (verify state, exchange code → long-lived token)
  → encrypt(token) → Connection row
  → auto-discovery job: ad accounts, pixels, catalogs, pages
  → user sees a pre-selected default (if only 1 account, no choice needed)
  → enqueue backfill (last 90 days) → live progress bar via SSE
```
Shopify: install link from our Shopify app (Partner dashboard) → merchant clicks *Install* → callback → offline access token → register webhooks → bulk-operation backfill.
Google: Google OAuth → list accessible customers (MCC tree) → auto-link Merchant Center by shared account → backfill via GAQL.

**Sync (queues)**
| Queue | Schedule | Notes |
|---|---|---|
| `sync.intraday` | every 15 min (ads), 15 min (orders fallback) | Last 2 days insights; orders `updated_at >= cursor`. |
| `sync.nightly` | 02:30 IST | Full reconcile of last 30 days + attribution window refresh (Meta restates 7d). |
| `sync.backfill` | on connect | 90 days (Shopify uses Bulk Operations). |
| `webhook.process` | event-driven | Shopify `orders/create`, `orders/updated`, `products/update`, `inventory_levels/update`, `app/uninstalled`. Idempotent by webhook id. |
| `catalog.push` | on inventory change + 30 min | Recompute product sets, diff, push to Meta/Merchant. |
| `rules.evaluate` | every 30 min | Evaluate automation rules, queue approvals/actions. |
| `reports.run` | cron per schedule | Generate xlsx/csv/pdf, email. |

**Rate limits:** per-connection token bucket in Redis (Shopify cost-based leaky bucket; Meta `x-business-use-case-usage` header; Google quota per developer token). Workers pause the queue lane on 429/`#80004` and resume after the reset window.

**Security:** AES-256-GCM envelope encryption (per-token random IV, key id for rotation), keys from env/KMS; tokens never sent to the client; refresh handled in worker before expiry; RBAC enforced in every service call (`OWNER > ADMIN > MARKETER > ANALYST > VIEWER`); audit log for all writes to ad platforms.

---

## 2. Folder structure

```
adpilot-india/
├─ prisma/
│  ├─ schema.prisma
│  └─ seed.ts
├─ src/
│  ├─ app/
│  │  ├─ (marketing)/page.tsx
│  │  ├─ (auth)/login/ …
│  │  ├─ (app)/
│  │  │  ├─ layout.tsx                 # sidebar, Simple/Pro toggle, health banner
│  │  │  ├─ onboarding/page.tsx        # 4-step 1-click wizard
│  │  │  ├─ overview/page.tsx          # unified dashboard
│  │  │  ├─ metrics/page.tsx           # custom metric builder
│  │  │  ├─ campaigns/                 # list + inline edit
│  │  │  │   └─ new/page.tsx           # cross-channel wizard
│  │  │  ├─ creatives/page.tsx         # asset hub
│  │  │  ├─ catalog/                   # product sets
│  │  │  ├─ rules/page.tsx             # automation rules
│  │  │  ├─ reports/                   # DSR, MoM, matrix, schedules
│  │  │  └─ settings/                  # connections, filters, team, targets
│  │  └─ api/
│  │     ├─ auth/[...nextauth]/route.ts
│  │     ├─ connect/[platform]/start/route.ts
│  │     ├─ connect/[platform]/callback/route.ts
│  │     ├─ webhooks/shopify/route.ts
│  │     ├─ webhooks/meta/route.ts
│  │     ├─ sync/status/route.ts       # SSE progress
│  │     └─ cron/[job]/route.ts
│  ├─ components/
│  │  ├─ ui/                           # shadcn
│  │  ├─ charts/  tables/  kpi/  wizard/  formula-editor/
│  ├─ server/
│  │  ├─ db.ts  redis.ts  auth.ts  rbac.ts  audit.ts
│  │  ├─ crypto/vault.ts               # AES-256-GCM
│  │  ├─ connections/  analytics/  catalog/  campaigns/  rules/  reports/
│  ├─ connectors/
│  │  ├─ shopify/ {client,oauth,sync,webhooks,graphql/}
│  │  ├─ meta/    {client,oauth,insights,write,catalog}
│  │  └─ google/  {client,oauth,gaql,write,merchant}
│  ├─ lib/
│  │  ├─ formula/ (parser, evaluator, allowed-fields)
│  │  ├─ india/ (inr-format, gst, pincode-state, festive-calendar)
│  │  └─ utm.ts  dates.ts  rate-limit.ts
│  └─ types/
├─ worker/
│  ├─ index.ts                         # boots all BullMQ workers
│  ├─ queues.ts  schedules.ts
│  └─ jobs/ {sync-shopify,sync-meta,sync-google,webhook,catalog-push,rules,reports}.ts
├─ docs/PHASE1_ARCHITECTURE.md
├─ .env.example
├─ docker-compose.yml                  # postgres + redis for local dev
└─ package.json
```

---

## 3. Required API scopes

### Shopify (public/custom app via Partner dashboard → enables 1-click install)
```
read_orders, read_all_orders*, read_products, read_inventory, read_locations,
read_customers, read_discounts, read_draft_orders, read_fulfillments,
read_markets, read_product_listings, read_publications, read_shipping
```
\* `read_all_orders` needs Shopify approval for >60 days of history; without it, backfill is capped at 60 days (UI will say so).
Webhooks: `orders/create`, `orders/updated`, `orders/cancelled`, `refunds/create`, `products/update`, `products/delete`, `inventory_levels/update`, `app/uninstalled`, plus mandatory GDPR topics (`customers/data_request`, `customers/redact`, `shop/redact`).

### Meta (Facebook Login for Business — System User token preferred for long-lived)
```
ads_management, ads_read, business_management, catalog_management,
pages_show_list, pages_read_engagement, instagram_basic,
instagram_manage_insights (optional), read_insights
```
Requires: Meta App in Live mode, **Advanced Access** via App Review for `ads_management`, `ads_read`, `catalog_management`, `business_management` (screencast + business verification). Until approved, works only for users with a role on the app (fine for the first internal brands).

### Google
```
https://www.googleapis.com/auth/adwords          (Google Ads API)
https://www.googleapis.com/auth/content          (Merchant Center / Content API)
openid  email  profile
```
Requires: **Google Ads Developer Token** (apply for Standard Access — Basic is limited to 15k ops/day), OAuth consent screen verification (sensitive scope), optional MCC `login-customer-id`.

---

## 4. Environment variable checklist
See `.env.example` in the project root. Summary of groups: Core, Auth, Database, Redis, Encryption (`ENCRYPTION_KEY_V1`, 32-byte base64), Shopify, Meta, Google (+developer token), Email, Storage (S3/R2), Cron secret, Sentry (optional).

---

## 5. Build order (confirms the phased plan)
1. ✅ **Phase 1** — this doc, schema, env.
2. **Phase 2** — vault, 1-click OAuth for all 3, onboarding wizard, workers + backfill.
3. **Phase 3** — Overview dashboard, India metrics (COD/RTO/GST), exclusion + spend-category filters, formula engine.
4. **Phase 4** — Product sets + Meta/Merchant push.
5. **Phase 5** — Campaign wizard, rules engine, DSR/MoM exports.

## 6. Decisions I made that you can overturn
- **Multi-tenant from day one** (Organization → many stores/ad accounts) so you can serve several brands/clients. 
- **Auth.js (email magic link + Google login)** rather than a custom login.
- **Shopify as public app** (Partner account) for true 1-click install; custom-app token paste is kept only as a Pro fallback.
- **Drizzle vs Prisma:** went with Prisma as you listed it first.
- **Ad insights stored in one daily fact table** keyed by level+entity — keeps the schema small and queries fast; hourly granularity is not stored in v1.
- **Out of scope for v1:** TikTok/Snapchat, WhatsApp commerce, Shiprocket/Delhivery RTO feeds (RTO is derived from Shopify fulfillment/cancel/refund status + a manual tag; courier API integration is a clean Phase 6).
