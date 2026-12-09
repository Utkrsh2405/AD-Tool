# Auth setup: contracts and ownership

Types and signatures live in `src/lib/auth-setup/contract.ts` (client-safe). Stubs that throw `not implemented` are at the paths below; builders fill the bodies and keep the exported signatures. Every file is `"use server"`, so export only async functions (put constants elsewhere).

## Foundation (done, do not rewrite)
- `src/server/settings/store.ts`: `getSetting/setSetting/deleteSetting/invalidateSettings`, `getPublicSettings()` (secrets masked to last 4), `resolveGoogleCreds()`, `resolveEmailProvider()`. Env wins over DB for AUTH_GOOGLE_ID/SECRET, RESEND_API_KEY, EMAIL_FROM, APP_URL.
- `src/server/url.ts` (+ pure `src/lib/app-url.ts`): `getAppOrigin()`, `absoluteUrl()`, `redirectUris()`, `redirectUri(platform)`, `isLocalOrigin()`, `originChanged()`, `envOrigin()` (sync, no request). Client: `clientRedirectUris()`. Precedence: APP_URL (a localhost value is ignored on live deployments) > `app.urlOverride` > request (`x-forwarded-host/proto`) > `VERCEL_PROJECT_PRODUCTION_URL` (prod) / `VERCEL_URL` (preview) > `http://localhost:3000`. Never set `APP_URL` or `AUTH_URL` on Vercel.
- `src/server/auth.ts`: lazy Auth.js config. Providers follow `auth.methods`: Google, Credentials `password`, Credentials `email-otp`, `dev` (only `NODE_ENV=development` and `ALLOW_DEV_LOGIN=1`). `signIn` callback enforces Google `email_verified` and `auth.signup` policy. JWT carries `sv` (User.sessionVersion): bump it to log everyone out of an account.
- `src/server/auth/`: `password.ts` (`hashPassword`, `verifyPassword`, `checkPasswordStrength`, `MIN_PASSWORD_LENGTH`), `otp.ts` (`issueCode`, `verifyCode`, `purgeOldCodes`), `rate-limit.ts` (`rateLimit`, `limitAuthAction`, `clientIp`, `hashKey`), `credentials.ts` (`checkPasswordLogin`), `pending.ts` (`signPendingToken`, `verifyPendingToken`), `policy.ts` (`isSignInAllowed`).
- `src/server/notify.ts`: `sendEmail` now uses the wizard-saved provider; `sendLoginEmail(to, code, purpose)` returns `{ok, reason?, devCode?}`, never throws.
- `src/server/setup/gate.ts`: `isSetupComplete`, `redirectToSetupIfIncomplete()` (use in /login), `requireSetupOpen()` (use in every /setup page), `enforceSetupForApp()` (already in the (app) layout).
- `src/server/setup/actor.ts`: `requireAuthAdmin()` (setup cookie while incomplete, else signed-in OWNER/ADMIN), `grantSetupCookie(userId)`, `getSetupClaimant()`, `clearSetupCookie()`.
- `src/server/session.ts`: `ensureOrgForUser(userId, email)`.

## Ownership map (builders)
| File | Action(s) | Rules |
|---|---|---|
| `src/server/setup/status.ts` | `getSetupStatus` | No auth needed while incomplete; once complete require admin. Never return secrets, ADMIN_EMAIL or SETUP_KEY. `claimableEmails` empty in production. |
| `src/server/setup/claim.ts` | `claimSetup` | Refuse if complete. Production: SETUP_KEY must exist and equal input (timingSafeEqual) and, if ADMIN_EMAIL set, email must match. Rate limit by IP. `checkPasswordStrength`, `hashPassword`; create or claim user (existing email allowed only while incomplete), `ensureOrgForUser`, make them OWNER, `grantSetupCookie`. Audit `setup.claimed`. |
| `src/server/setup/methods.ts` | `saveAuthMethods` | `requireAuthAdmin`; refuse a combo that locks everyone out (at least one working method, OTP needs email provider, Google needs credentials); `setSetting("auth.methods")`; `logAudit("auth.methods.changed")`. |
| `src/server/setup/google.ts` | `saveGoogleCredentials`, `testGoogleCredentials` | Store via `setSetting("auth.google")` (empty secret keeps old). Test: format check of client id, and a call to Google discovery; never echo secret. Return `redirectUris()`. Audit. |
| `src/server/setup/email.ts` | `saveEmailProvider`, `sendTestEmail` | Store `email.provider`; test email goes to the actor's address by default via `sendEmail`. Plain-English note: Resend sandbox only mails the account owner. Audit. |
| `src/server/setup/signup.ts` | `saveSignupPolicy` | Validate emails/domains; audit. |
| `src/server/setup/finish.ts` | `finishSetup`, `getRedirectUris` | Require at least one working login method AND the claimant to hold a password or Google; write `app.setup {completedAt, completedByUserId, lastKnownOrigin: await getAppOrigin()}`; `clearSetupCookie`; audit. `getRedirectUris` is public-safe (just URLs). |
| `src/server/auth-flows/request-code.ts` | `requestLoginCode` | Generic `{sent:true}` response whether or not the account exists; only send if `isSignInAllowed`; `limitAuthAction`; honour cooldown (return `cooldownSec`); `sendLoginEmail`; `devCode` only from `sendLoginEmail` in development. |
| `src/server/auth-flows/verify-code.ts` | `verifyLoginCode` | For RESET/SETUP_VERIFY UI steps that need a pre-check; consuming a LOGIN code here would break sign-in, so LOGIN is verified only inside `signIn`. |
| `src/server/auth-flows/password-login.ts` | `startPasswordLogin` | Calls `checkPasswordLogin`. If `otpAs==="SECOND_FACTOR"`: `issueCode` + `sendLoginEmail`, return `{needsCode:true, pending: signPendingToken(...)}`; UI then calls `signIn("password",{email,pending,code,redirect:false})`. Otherwise `{needsCode:false}` and UI calls `signIn("password",{email,password,redirect:false})`. |
| `src/server/auth-flows/reset.ts` | `requestPasswordReset`, `completePasswordReset` | Generic response; RESET code; on success set new hash, `passwordUpdatedAt`, `sessionVersion+1`, clear lock, audit. |
| `src/server/auth-flows/change-password.ts` | `changePassword` | Signed-in user; verify current; strength; bump `sessionVersion`; audit. |

UI builders own `src/app/setup/**` (replace the placeholder, keep `requireSetupOpen()`), `src/app/login/**` (keep `redirectToSetupIfIncomplete()`), and the settings sign-in page. UI errors: `signIn(..., {redirect:false})` returns `code` in `"invalid" | "locked" | "rate_limited" | "otp_invalid"` (if beta.25 drops `code`, treat any error as `invalid` and call the flow actions for details).

## Security rules every builder must keep
No plaintext passwords or codes in logs, DB, audit entries or responses. Generic responses for unknown emails. Secrets only via `setSetting` (vault-encrypted) and returned only masked. Audit with `logAudit` (needs an `orgId`: use the actor's). Only OWNER/ADMIN change settings after setup. Setup actions refuse once complete (except via an admin session in settings). Add `export const runtime = "nodejs"` to any route handler that touches Prisma/scrypt.

## Dev reset
`npm run reset-setup` clears `app.setup`, all password hashes, login codes and throttle rows (refuses in production/Vercel), then `/setup` shows the wizard again. In dev, signed-in sessions are not forced to /setup; signed-out visitors are.

## Vercel checklist
Set in Vercel env: `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `ENCRYPTION_KEY_V1`, `PII_HASH_SALT`, `SETUP_KEY`, optional `ADMIN_EMAIL`, `CRON_SECRET`, `REDIS_URL` (recommended). Do NOT set `APP_URL`, `AUTH_URL`, `ALLOW_DEV_LOGIN`. After adding a domain, add `<domain>/api/auth/callback/google` (and the connect callbacks) in Google/Meta/Shopify; the setup page shows the exact URLs and `originChanged()` flags a new domain.
