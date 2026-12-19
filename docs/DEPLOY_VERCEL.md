# Put AdPilot India live on Vercel

Plain steps, no coding. Takes about 30 minutes.

## 1. Create the database (Neon, free)
1. Sign up at neon.tech and create a project (region: Mumbai or Singapore).
2. Copy two addresses: the **pooled** one (name contains `-pooler`) and the **direct** one.

## 2. Import the project into Vercel
1. Push the code to GitHub, then in Vercel choose **Add New > Project** and import it.
2. Build settings are already in `vercel.json` (the build runs `prisma generate` for you).

## 3. Add environment variables (Vercel > Settings > Environment Variables)
| Name | What to put |
|---|---|
| `DATABASE_URL` | Neon pooled address |
| `DIRECT_URL` | Neon direct address |
| `AUTH_SECRET` | Any long random text (32+ characters) |
| `ENCRYPTION_KEY_V1` | Random 32-byte key, base64 (see `.env.example`) |
| `PII_HASH_SALT` | Random text, 16+ characters |
| `ADMIN_EMAIL` | (optional) Only this email may claim setup |
| `CRON_SECRET` | Random text. Vercel sends it to your sync jobs |
| `S3_BUCKET` (+ S3 keys) | File storage. Vercel's disk is read-only |

Leave `APP_URL` **empty** (do not add it on Vercel). If set, it pins the address and silently wins over the address saved in the setup wizard and everything else, so a stale value (for example `http://localhost:3000`) breaks Google sign-in. The wizard address step, Settings > Sign-in & security and Settings > Health & demo all warn when it is set. The app otherwise follows whatever domain it is opened on. Open **Settings > Setup > Deployment checklist** to see any missing names (names only, never values).

Create the tables once from your computer: set `DATABASE_URL`/`DIRECT_URL` to Neon and run `npx prisma db push`.

## 4. First visit
Open `https://your-project.vercel.app/setup` and finish the wizard (sign-in methods, integrations). Setup locks itself when done. Do this right after the first deploy: until then, anyone who opens the address can claim the owner account (set `ADMIN_EMAIL` to limit it to one email).

## 5. Add your own domain
Vercel > Settings > Domains > add `app.yourbrand.in` and follow the DNS steps. Nothing to change in the app: redirect links, report links, webhook addresses and the addresses shown in Connections all switch to the new domain automatically. If the saved address ever differs, **Settings > Setup > App address** shows a warning and an **Update saved address** button.

## 6. The three places that cannot update themselves
These live in other companies' consoles. Paste the exact values shown in **Settings > Connections** (they use your current domain):
1. **Google Cloud > Credentials > OAuth client**: Authorized redirect URIs: `https://YOUR-DOMAIN/api/connect/google/callback` and `https://YOUR-DOMAIN/api/auth/callback/google`; Authorized JavaScript origin: `https://YOUR-DOMAIN`.
2. **Meta for Developers > Facebook Login > Valid OAuth Redirect URIs**: `https://YOUR-DOMAIN/api/connect/meta/callback`.
3. **Shopify Partner app > Allowed redirection URLs**: `https://YOUR-DOMAIN/api/connect/shopify/callback`.

Preview deployments get a different address each time; connect providers from your real domain only.

## Background jobs: what works and what does not
- **Vercel Cron** (in `vercel.json`) calls `/api/cron/nightly` once per day at 21:00 UTC (02:30 IST) with `CRON_SECRET`. This daily schedule is compatible with Vercel Hobby. More frequent schedules require Pro.
- The BullMQ worker (`npm run worker`) needs an always-on process and cannot run on Vercel. Run it on any small server (Railway, Render, a VPS) with the same environment variables and a `REDIS_URL` (Upstash works over its Redis-protocol URL). Without it, the cron can enqueue jobs but they will wait in the queue.
- The Vercel cron only triggers the nightly sync. Token refreshes, report schedules, catalog refreshes, and automation rules use the BullMQ worker and will not run on Vercel by itself.
- Serverless functions have time limits (60s set for cron/callback). Very large first-time syncs should run on the worker.
- A GitHub push triggers deployment only if this repository is connected to a Vercel project. Add the required environment variables in Vercel and provision the database before using the deployed app.
