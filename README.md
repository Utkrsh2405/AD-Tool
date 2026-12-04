# AD Tool

Next.js App Router command center for D2C commerce and performance marketing. The current foundation includes Google sign-in, workspace membership, encrypted integration credentials, Shopify/Meta/Google sync workers, and a workspace-scoped analytics dashboard.

## Dashboard

The overview combines Shopify orders and campaign-level ad insights for the selected date range. It supports excluding test/cancelled orders, excluding order notes and sales channels, spend-category filtering, period-over-period comparisons, campaign classification, monthly performance budget targets, and pinned custom metrics.

Custom formulas are parsed as arithmetic expressions (not executed as JavaScript). Available fields: `grossSales`, `netSales`, `discounts`, `refunds`, `orders`, `adSpend`, `performanceSpend`, `conversions`, `clicks`, and `impressions`. Use `+`, `-`, `*`, `/`, unary signs, and parentheses.

Amounts are shown in the workspace currency. Records with a different currency are excluded and surfaced in a dashboard notice; currency conversion is not implemented.

## Local development

1. Install Node.js and PostgreSQL. Redis is required for background sync jobs.
2. Install dependencies with `npm ci`.
3. Copy `.env.example` to `.env` and configure the database, Redis, Google sign-in, OAuth providers, and encryption key ring.
4. Generate the Prisma client with `npm run db:generate`.
5. Apply the Prisma schema to the database with `npx prisma db push`.
6. Start the dashboard with `npm run dev`. Run the sync worker separately with `npm run worker`.

The worker and OAuth flows require valid provider credentials. Never commit `.env` or encryption keys.

## Features

All feature pages are workspace-scoped and share the sidebar navigation. Editing requires the operator role unless noted.

- **Dashboard layout** – analysts and above can choose *Customize layout* on the overview to drag widgets into a new order (or use the arrow buttons), switch them between full and half width, and hide them. The layout is saved per workspace in the default `Dashboard` record.
- **Reports** (`/reports`) – CSV exports of the performance summary, daily revenue & spend, campaign performance, and orders for any range up to 365 days. Every export is logged as a `Report` row. Cells that start with formula characters are prefixed with `'` so spreadsheets do not run them.
- **Product sets** (`/product-sets`) – AND/OR rule groups over synced Shopify products (title, vendor, type, status, SKU, tags, collections, price, inventory, sales velocity). Publishing creates or updates a Meta catalog product set (`retailer_id` filter) and/or serves a signed Google Merchant Center supplemental feed that sets `custom_label_0`–`custom_label_4`. Item ID templates (`{productId}`, `{variantId}`, `{sku}`, `{country}`) must match the IDs in your catalog. Published sets are re-evaluated after each Shopify product sync.
- **Campaign plans** (`/campaigns`) – plan one campaign for Meta and Google Ads with shared naming, dates, landing page and UTM tagging, and a budget per channel. Publishing creates each campaign **paused**: Meta campaigns get a campaign-level daily budget, and Google Search or Display campaigns get a new budget plus a UTM final URL suffix. Ad sets, ad groups and creatives are still set up in each ad platform.
- **Automated rules** (`/rules`) – rules filter campaigns by platform, category and name, and check up to three conditions (spend, ROAS, CPA, CPC, CTR, conversions, clicks, impressions) over a lookback window, optionally requiring each of the last N days to match. Actions: pause, activate, raise or lower the daily budget by a percentage (with an optional cap or floor), or record an alert. New rules default to dry run. Rules only look at days the ad account has finished in its own timezone and skip campaigns missing insight data for any day in the window. Each campaign has a cooldown before it can be actioned again, and every result goes to `RuleExecution`. The worker runs enabled rules every hour at minute 5; *Run now* runs one rule straight away.

Run the unit tests with `npm test`.

## Current scope

Currency conversion, XLSX/PDF exports, scheduled report delivery, and ad set/ad creation in published campaigns are not implemented yet. Publishing and rule actions call the Meta Graph API (`META_API_VERSION`) and Google Ads API v20 with the connected account's OAuth token.
