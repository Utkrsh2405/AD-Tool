# AdPilot India

Next.js App Router application for D2C commerce and performance marketing. It uses PostgreSQL via Prisma and supports background jobs with Redis/BullMQ.

## Local development

Requirements: Node.js 20 or later, Docker Compose, and npm.

```sh
docker compose up -d
cp .env.example .env
npm ci
npx prisma db push
npm run dev
```

Run the background worker in a separate terminal with `npm run worker`. Configure provider credentials in `.env` when enabling Google, Meta, Shopify, or email integrations. Never commit `.env` or production secrets.

## Deploy to Vercel

See [docs/DEPLOY_VERCEL.md](./docs/DEPLOY_VERCEL.md) for database provisioning, required environment variables, first-run setup, OAuth callback URLs, and background-job limitations. The configured once-daily Vercel Cron is compatible with Hobby; higher-frequency jobs require Pro, and the BullMQ worker must run separately from Vercel.
