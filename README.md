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

## Current scope

The codebase is being built in phases. Analytics and formula-based custom metrics are available when synced data exists. Product-set publishing, cross-channel campaign publishing, report exports, dashboard drag-and-drop layout editing, and automated rules are not implemented yet.