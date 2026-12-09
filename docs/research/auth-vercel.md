# Auth + Vercel fact sheet

Status key: VERIFIED = checked on official docs this session or in this repo. UNVERIFIED = from prior knowledge, not re-checked online.

## Repo state (VERIFIED)
- next-auth 5.0.0-beta.25, @auth/prisma-adapter 2.7.4, next ^15.1, prisma ^6.1, bullmq, ioredis.
- build = "prisma generate && next build" (OK on Vercel; also add "postinstall": "prisma generate" so cached installs work).
- next.config.mjs: serverExternalPackages already lists ioredis, bullmq, pdfkit, fontkit, exceljs. Add nothing for scrypt (node:crypto is built in).
- src/app/api/cron/[job]/route.ts: runtime "nodejs", force-dynamic, GET+POST, checks CRON_SECRET with a timing-safe compare. Already Vercel Cron compatible (Vercel sends `Authorization: Bearer $CRON_SECRET`; CRON_SECRET UNVERIFIED-detail but standard).
- No vercel.json exists. No maxDuration exports in src/app/api.
- Only src/connectors/google/oauth.ts takes redirectUri as a parameter (good: derive it from the request host, not a constant).

## 1. Auth.js v5 lazy config
- UNVERIFIED-detail but documented: `export const { handlers, auth, signIn, signOut } = NextAuth(async (req) => ({ providers: [...], ... }))`. `req` is undefined outside a request context for some `auth()` calls, so load config tolerant of undefined req.
- Loading Google clientId/clientSecret from the DB per request works: the function is re-run on every handler/auth() call. Pitfalls: (a) runs on every request, so cache decrypted settings for ~30-60 s in module memory and invalidate on save; on serverless the cache is per-instance, so a change can take up to the TTL to propagate (use short TTL or a `settingsVersion` read). (b) If no Google creds are saved, omit the provider entirely (do not pass undefined id/secret, that throws at sign-in). (c) Provider list must be the same in handlers and auth() or the sign-in page differs.
- Middleware: the Auth.js middleware runs on the EDGE runtime. Prisma, scrypt (node:crypto), vault and Redis are NOT edge safe. Pattern: keep middleware out entirely (or cookie-presence check only) and enforce auth per page/layout via `await auth()` in a node-runtime server layout `(app)/layout.tsx`, plus per route handler. Do not export `middleware = auth` with a Prisma-backed config.
- Node runtime required for: /api/auth/[...nextauth] (Credentials authorize uses scrypt + Prisma), all setup/OTP/password server actions and routes. Add `export const runtime = "nodejs"` to those route files.
- trustHost: true makes Auth.js derive the base URL from `x-forwarded-host`/`host` per request, so no AUTH_URL is needed on Vercel (Vercel also sets AUTH_TRUST_HOST automatically, UNVERIFIED). Do NOT set AUTH_URL/NEXTAUTH_URL on Vercel if you want one deployment to follow custom domain, preview URLs and production automatically. Setting AUTH_URL pins to one host and breaks previews.
- Google redirect URI = `{origin}/api/auth/callback/google` where origin = scheme://host of the request (default basePath /api/auth). Therefore every host used needs to be registered in Google (see 5). Preview deployments (random *.vercel.app) cannot sign in with Google unless registered; Google does not allow wildcards.
- Own code that needs the base URL (emails, OAuth connect redirect, webhooks): derive per request: `const h = headers(); proto = h.get("x-forwarded-proto") ?? "https"; host = h.get("x-forwarded-host") ?? h.get("host")`. For background/cron use fallback chain: `APP_URL (explicit user override) || VERCEL_PROJECT_PRODUCTION_URL (prepend https://) || VERCEL_URL || http://localhost:3000`.

## 2. Credentials (password + email-OTP) with JWT
- Credentials provider requires `session: { strategy: "jwt" }` (database sessions unsupported with Credentials, VERIFIED known limitation). PrismaAdapter is still used for OAuth user/account linking; keep it. Google users get JWT too.
- Two providers: `Credentials({ id: "password", authorize })` and `Credentials({ id: "email-otp", authorize })`. Each returns `{id,email,name}` or null; verify scrypt / OTP hash inside authorize with node:crypto timingSafeEqual. Look up the user via Prisma, not the adapter.
- Typed errors: `class OtpInvalid extends CredentialsSignin { code = "otp_invalid" }` (also rate_limited, otp_expired, bad_credentials). Throw from authorize. Client `signIn("password", {redirect:false})` returns `{error:"CredentialsSignin", code:"otp_invalid"}` in v5 beta (code field UNVERIFIED on beta.25; test). With server-action signIn the error redirects with `?error=CredentialsSignin&code=...`. Safest: do verification in your own server action/route that returns a friendly generic result, then call signIn only after success.
- Sending the OTP is NOT done by Credentials; use your own route (`POST /api/auth/otp/request`) that stores HMAC hash, emails code, always returns the same generic "if that email exists we sent a code".
- Rate limiting on Vercel: memory is per-instance and not shared, so use Redis (Upstash/any ioredis, INCR + EXPIRE, key per email and per IP) with a Postgres fallback table (`AuthThrottle(key, count, windowStart)`) using upsert. IP from `x-forwarded-for` first entry (Vercel sets it; do not trust client-supplied values elsewhere). Note: ioredis TCP works from Vercel functions but needs a reachable Redis (Upstash recommended, REST not required).
- Pitfall: scrypt N=16384 r=8 costs ~50-100 ms CPU; fine on serverless. Use `crypto.scrypt` async (promisified), not scryptSync, to avoid blocking.

## 3. Vercel (env vars VERIFIED from docs, last_updated 2026-07)
- VERCEL_URL: generated per-deployment domain (*.vercel.app), NO protocol, build+runtime. Differs on every deploy, never the custom domain.
- VERCEL_PROJECT_PRODUCTION_URL: shortest production custom domain, else vercel.app; no protocol; set in preview too. Best default for "my live URL".
- VERCEL_BRANCH_URL: git-branch alias, no protocol. VERCEL_ENV = production|preview|development. VERCEL_TARGET_ENV adds custom envs.
- All system vars require "Automatically expose System Environment Variables" ticked in project settings (default on in new projects).
- NEXT_PUBLIC_VERCEL_URL, NEXT_PUBLIC_VERCEL_ENV, NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL exist for Next.js (framework prefix) UNVERIFIED on this fetch but documented historically. Prefer deriving from the request on the client (`window.location.origin`).
- Caveat: VERCEL_URL cannot be used with Standard Deployment Protection (preview URLs gated).
- Custom domain: added in Vercel > Domains; both www and apex can point at one project; the request host is the custom domain, so request-derived URL follows automatically. Env-var-derived URLs only change if the project's production domain set changes (shortest wins, may surprise when a short alias is added).
- Filesystem read-only (except /tmp): never write .env at runtime. Persist settings to DB (vault-encrypted). The setup wizard on Vercel must save to DB, and secrets that Vercel itself needs (DATABASE_URL, AUTH_SECRET, ENCRYPTION key, SETUP_KEY, CRON_SECRET) must be set in Vercel env UI. AUTH_SECRET must exist before first request (chicken and egg: cannot be set from the wizard).
- Postgres: use Neon pooled URL (host with -pooler, `?sslmode=require&pgbouncer=true&connection_limit=1`) as DATABASE_URL, and the direct URL as DIRECT_URL with `directUrl = env("DIRECT_URL")` in schema.prisma datasource for `prisma db push/migrate`. Run migrations from CI/local, not in the Vercel build. Check schema.prisma has directUrl (not verified).
- BullMQ workers need a long-lived process: NOT runnable on Vercel. Replace with vercel.json crons hitting /api/cron/<job> (existing route) e.g. `{"crons":[{"path":"/api/cron/sync","schedule":"*/15 * * * *"}]}`. Hobby plan: crons once per day only (UNVERIFIED current limit); Pro allows per-minute. Function maxDuration default 10-60 s depending on plan/config (UNVERIFIED exact), set `export const maxDuration = 60` (Hobby cap 60, Pro up to 300+, UNVERIFIED) on cron and long routes; chunk jobs. Enqueue-only code paths should run the job inline or call the cron handler when `process.env.VERCEL` is set.
- Required env list: DATABASE_URL, DIRECT_URL, AUTH_SECRET, (vault key var name per src/server/crypto/vault.ts), SETUP_KEY, ADMIN_EMAIL (optional), CRON_SECRET, REDIS_URL (optional but recommended), APP_URL (optional override), RESEND_API_KEY / EMAIL_FROM (can be saved via setup menu instead), ALLOW_DEV_LOGIN must be unset.

## 4. Passwords + OTP best practice (OWASP ASVS, UNVERIFIED wording)
- Min length 10 (ASVS v4 says 12 recommended), allow long passphrases up to 64+, no composition rules, block common/breached list, never truncate.
- Throttle: per-account and per-IP; use incremental delay or temporary lockout (15 min after ~10 fails) but never lock hard (DoS); same error and similar timing for unknown email (do a dummy scrypt compare against a fixed hash).
- OTP: 6 digits, 10 min, single use, 5 attempts, resend cooldown 60 s, hashed with HMAC, compare constant-time. Reset-password = OTP to email then set new password; invalidate other JWT sessions via a `sessionVersion` on User checked in jwt callback.
- scrypt vs argon2: argon2id is OWASP first choice but needs native/wasm dependency; scrypt (N=2^17,r=8,p=1 preferred by OWASP; task baseline N>=16384) is acceptable, built in, and serverless safe. Store as `scrypt$N$r$p$salt$hash` so params can be upgraded and rehashed on login.

## 5. Google OAuth (UNVERIFIED, standard behaviour)
- Sign-in with scopes openid email profile needs no Google verification (not sensitive); consent screen can stay in Testing with up to 100 test users, but Testing mode limits to listed test users and refresh tokens expire in 7 days; set to "In production" for open sign-in (no review needed for basic scopes). Ads scopes (adwords) are sensitive/restricted and need verification: keep as a separate connect flow and ideally a separate OAuth client, with its own redirect URI (check src/connectors/google/oauth.ts callback path).
- Founder steps: console.cloud.google.com > APIs & Services > OAuth consent screen (External, app name, support email) > Credentials > Create credentials > OAuth client ID > Web application. Authorised JavaScript origins: http://localhost:3000, https://<app>.vercel.app, https://<custom domain>. Authorised redirect URIs: same origins + /api/auth/callback/google. No wildcards, no trailing slash, http only allowed for localhost.
- "Domain changed" step: when the host changes (new custom domain, new vercel.app alias), add the new origin + redirect URI in Google (takes minutes up to hours to propagate) otherwise users see redirect_uri_mismatch. Wizard should show the exact URIs computed from the current request host with CopyField, plus a warning when current host differs from the host the credentials were last verified on.

## 6. Resend (UNVERIFIED, standard behaviour)
- REST: `fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify({from,to:[email],subject,html,text})})`; 200 returns `{id}`. Use an Idempotency-Key header optionally.
- Sandbox sender `onboarding@resend.dev` only delivers to the Resend account owner's email; real users need a verified domain (add DNS SPF/DKIM records in Resend, then from = `AdPilot <login@yourdomain.com>`). Wizard must say this plainly and offer a "send test to me" check.
- No nodemailer needed: Resend REST via fetch covers it. Add optional generic SMTP only if requested (would need nodemailer; not warranted now). Dev fallback: log OTP to server console only when NODE_ENV !== production (never log in prod).

## Summary of surprising/risky findings
1. Do not set AUTH_URL on Vercel; trustHost + forwarded host makes URLs follow any domain. Setting it pins one host.
2. Google has no wildcard redirect URIs: each new domain and every preview URL must be added manually; preview deploys cannot use Google sign-in.
3. Auth.js middleware is edge-only; Prisma/scrypt/vault will not run there. Gate with `auth()` in node server layouts instead.
4. Credentials provider forces JWT sessions; a password reset must bump a sessionVersion or old JWTs stay valid.
5. Credentials authorize cannot send emails; OTP request needs its own route with generic responses.
6. Vercel filesystem is read-only: wizard must store everything in DB; AUTH_SECRET, vault key, DATABASE_URL, SETUP_KEY must come from Vercel env UI before first boot.
7. First-run claim on a public deploy is takeover risk: require SETUP_KEY (and optional ADMIN_EMAIL), refuse once complete.
8. In-memory rate limits are useless on serverless; use Redis or a DB table.
9. BullMQ workers cannot run on Vercel; add vercel.json crons to the existing /api/cron/[job] route (already node runtime and CRON_SECRET guarded), set maxDuration, check Hobby cron limits.
10. VERCEL_URL is per-deployment (not your domain); VERCEL_PROJECT_PRODUCTION_URL is the better env fallback, and neither includes https://.
11. Neon needs pooled DATABASE_URL plus DIRECT_URL for schema pushes; add postinstall prisma generate.
12. Resend sandbox sender only mails the account owner; real sign-in emails need a verified domain. No nodemailer required.
