# AdPilot India - Local Setup (Windows PowerShell)

## Quick start
`npm ci`, then `npm run setup` (creates `.env` with fresh secrets and the database tables), then `npm run dev`.
Without Docker, put portable Node, PostgreSQL (`pgsql`) and Redis (`redis`) in `%USERPROFILE%\ad-tool-runtime` and run `.\scripts\start-local.ps1`.

```powershell
docker compose up -d
Copy-Item .env.example .env
npm install
# Generate secrets and paste into .env
node -e "console.log('ENCRYPTION_KEY_V1='+require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log('AUTH_SECRET='+require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log('PII_HASH_SALT='+require('crypto').randomBytes(16).toString('hex'))"
node -e "console.log('CRON_SECRET='+require('crypto').randomBytes(24).toString('hex'))"
npx prisma db push
```

Then run two terminals:

```powershell
npm run dev      # terminal 1 -> http://localhost:3000
npm run worker   # terminal 2 -> queue counts: http://localhost:4001
```

## Platform dev-console registration

| Platform | What to register |
|---|---|
| Shopify (Partner dashboard) | App URL `http://localhost:3000`; allowed redirect URL `http://localhost:3000/api/connect/shopify/callback`; scopes from `SHOPIFY_SCOPES`. Webhooks need a public HTTPS URL (ngrok/cloudflared, then set `APP_URL`); without it, scheduled syncs still work. Put API key/secret in `.env`. |
| Meta (developers.facebook.com) | Valid OAuth Redirect URI `http://localhost:3000/api/connect/meta/callback`. App in Development mode works for the app's admins/testers; Live mode + App Review is needed for other users. Set `META_APP_ID`, `META_APP_SECRET`. |
| Google (Cloud Console) | Web OAuth client with redirect URI `http://localhost:3000/api/connect/google/callback`; enable Google Ads API (and Content API for Shopping); add yourself as a test user on the consent screen. Developer token from your Google Ads manager account (test-level works on test accounts) -> `GOOGLE_ADS_DEVELOPER_TOKEN`. |

## Product sets
- **What goes where**: a set is a rule tree over Shopify products. *Meta*: we create/update a product set in your Commerce catalog (filter on retailer ids, or a custom label for very large sets). We never replace catalog items; your Shopify Facebook & Instagram channel/feed fills the catalog. *Google*: we write `customLabel0..4` through a supplemental data source (Merchant API `productInputs`) and never touch primary products. Products that stop matching have the label removed.
- **Merchant API prerequisites**: enable the Merchant API in the Google Cloud project (the Content API for Shopping is sunset in Aug 2026); the connected Google user needs access to the Merchant Center account; reconnect Google after upgrading so the scope is granted. Then subdivide your PMax listing groups by the custom label shown on the set page.
- **Auto-refresh**: Shopify webhooks (`products/update`, `products/delete`, `inventory_levels/update`) and syncs trigger a debounced refresh (60 s, one job per org). A 30-minute safety schedule also runs. A refresh recomputes membership and pushes only sets whose membership hash changed. Item maps are rebuilt nightly. Requires `npm run worker`.

## Dev login
In development mode the login page accepts email only (no password). Enter any email; an org is created on first login. Then open Connections and connect each platform.

## Manual cron triggers
```powershell
curl.exe -H "authorization: Bearer $env:CRON_SECRET" http://localhost:3000/api/cron/intraday
```
Jobs: `intraday`, `nightly`, `refresh-tokens`. (Set `$env:CRON_SECRET` to the same value as in `.env`.)

## Troubleshooting
1. **ECONNREFUSED 5432/6379**: containers are not up. Start Docker Desktop, then `docker compose ps`.
2. **Encryption key error**: `ENCRYPTION_KEY_V1` must be 32 random bytes in base64 (use the one-liner above), with no quotes or trailing spaces.
3. **OAuth `redirect_uri` mismatch**: the URI in the platform console must exactly match `APP_URL` + `/api/connect/<platform>/callback` (scheme, port, no trailing slash).
4. **Worker idle / jobs stuck**: make sure `npm run worker` is running with the same `REDIS_URL` as the web app; check `http://localhost:4001`. SyncRuns left QUEUED/RUNNING after a crash block new fan-out for that connection; fix or delete them in `npx prisma studio`.

## Phase 5: launcher, rules and reports
- **Safety**: everything the launcher creates is PAUSED unless you untick "Start paused" and confirm the final review. A single budget raise above 50% needs explicit confirmation; automations refuse it unless the rule has a max budget cap. `MAX_DAILY_BUDGET_INR` (default 100000) is a hard cap.
- **Storage**: set `S3_*` for creatives and report files; otherwise files go to `./.data/uploads` (local dev only).
- **Email**: set `RESEND_API_KEY` and `EMAIL_FROM` for alerts and scheduled digests. Without them emails are skipped and logged.
- **Worker**: `npm run worker` also runs queues `rules` (every 30 min, orgs with enabled rules) and `reports` (due-schedule check every 15 min, IST). Rules require approval by default; review pending actions in Rules.
- **Webhooks** (e.g. Google Sheets Apps Script): https only; private, loopback and link-local addresses are blocked.
