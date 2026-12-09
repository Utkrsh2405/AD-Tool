# Rules API (AdPilot India)

Single owner: the rules engine (`src/server/rules/**`, `src/components/rules/**`, `src/lib/rules/**`).
Page builders import from `@/server/rules/api` (server actions, `"use server"`), types from `@/server/rules/api-types`,
and UI from `@/components/rules/*`. Every function checks the signed-in user's org and role. All return
`{ ok: true, ... } | { ok: false, error }` with plain-English errors.

## Storage mapping (no schema changes)

| Concept | Where |
| --- | --- |
| Entity type | `AutomationRule.entityType` (PRODUCT, CREATIVE, AD, CAMPAIGN) |
| PRODUCT action | `actionType`: `PAUSE` = exclude from ads, `ENABLE` = put back, `NOTIFY_ONLY` = flag only |
| CREATIVE / AD action | `PAUSE` or `NOTIFY_ONLY` |
| Conditions (PRODUCT/CREATIVE/AD) | `conditions` JSON in catalogue shape `{ metric, op: gt\|gte\|lt\|lte\|eq\|neq, value, windowDays? }` (`src/lib/rules/catalogues.ts`) |
| Settings | `scope` JSON: `protectRevenue {value, windowDays}`, `autoReinclude`, `minSpend`, `runEveryHours`, `preset` |
| Never-exclude (rule specific) | `AutomationRule.exemptions` (product id array); org-wide: `StoplossExemption` table. Both are honoured. |
| Exclusion limit | `AutomationRule.exclusionCapPct` (default 20 when empty) |
| Excluded products | system `ProductSet` (`isSystemStoploss = true`, `autoRefresh = false`) pushed with `pushSet()` |
| Per-product runs | `RuleRun` (`entityExtId` = product id, `snapshot.productAction` EXCLUDE / INCLUDE / ALERT, `snapshot.estSavedSpend`, `snapshot.estimated = true`) |
| Budget floor | `scope.minBudget` on campaign rules (ceiling is the existing `maxBudgetCap`) |

Campaign rules keep their existing shape; `listRules`/`saveRule`/`toggleRule` delegate to the existing code for them.
Note: the existing `/rules` page should filter its query with `entityType: { in: ["CAMPAIGN","ADSET"] }` so product/creative rules do not appear there.

## Functions (`@/server/rules/api`)

- `listRules(orgId, entityType)` -> `{ rules: RuleListItem[] }` (VIEWER). Includes `summary`, `pendingCount`, `lastRunAt`, `draft`.
- `saveRule(input)` -> `{ id }` (MARKETER). `input` is `EntityRuleDraft & { id? }` for PRODUCT/CREATIVE/AD (see `src/lib/rules/entity-templates.ts`), or the existing campaign input. Turning approval off needs an Admin and the typed phrase `NO APPROVAL`. Raising the exclusion limit is Admin only.
- `toggleRule(ruleId, enabled)`, `duplicateRule(ruleId)` (copy is OFF and asks for approval).
- `runRuleDry(ruleId)` -> `{ result: DryRunOutput }`. No writes at all: no RuleRun rows, no set changes, no notifications, no audit. Returns the item list, `estSavedSpend` (an estimate) and what was left alone and why.
- `runRule(ruleId)` -> `{ result: RunOutput }` (MARKETER; Admin if the rule acts without approval). Creates per-product `RuleRun` rows. Applies immediately only when `requireApproval = false`; otherwise rows are `PENDING_APPROVAL` and are approved with the existing `approveRun(runId)` / `dismissRun(runId)` in `@/server/rules/actions`.
- `ruleHistory(ruleId, limit?)` -> `{ items: RuleHistoryItem[] }`.
- `exportRunLog(orgId, entityType, { from, to })` -> `{ filename, csv, rowCount }` (IST dates, inclusive, max about 13 months). The client downloads the text as a Blob (see `EntityRulesPanel`). Columns: date (IST), rule, applies to, item, item id, what triggered it (with actual values), action, status, applied at, estimated spend saved (labelled estimate), details, approved by.
- Exemptions: `listExemptions(orgId)`, `addExemption(productId, note?)`, `removeExemption(productId)`, `searchProducts(query)`.
- `setExclusionCap(ruleId | "all", pct)` Admin only, 1 to 100.
- `getStoplossSummary(orgId)` -> excluded count, catalogue size, %, limit, pending approvals, estimated saving (30 days).

Seeding helpers (server, not actions): `ensureTemplateRules(orgId, "PRODUCT"|"CREATIVE"|"AD")`, `ensureBudgetPresetRules(orgId)` in `src/server/rules/seed.ts` (idempotent via `managedKey`).

## UI

- `EntityRulesPanel` (`src/components/rules/entity-rules-panel.tsx`): `<EntityRulesPanel orgId entityType="PRODUCT" canEdit isAdmin />`. Rule list (name, toggle, edit/history/duplicate), Add Rule, preview, run now, history with approve/dismiss, run-log download. For PRODUCT it also shows `StoplossControls` (limit, never-exclude list). Use `entityType="CREATIVE"` or `"AD"` for the creative manager tabs.
- `RuleBuilder` accepts `entityType` (+ `entityInitial`); without it, it is the unchanged campaign builder.
- `RuleShell` gained optional `badges`, `renderExtra`, `readOnly`.
- Budget presets are in `RULE_TEMPLATES` (`budget-up-20`, `budget-down-10`) so the existing Templates tab shows them; use `budgetPresets()` from `src/server/rules/templates.ts` for a dedicated tab.

## Safety rules implemented

- Exclusion cap: planned per run (worst waste first), reserved for pending approvals, and asserted again inside the DB transaction that writes membership (`assertWithinCap`): total excluded never passes the limit.
- Exempt products (table or rule list) are never excluded, also re-checked at approval time.
- "Do not exclude if revenue >= Y" (`protectRevenue`) is applied before the cap.
- Approval default on; stale (older than 48 hours) suggestions are skipped; cooldown per product; stale product data (nothing synced in 3 days) skips the run.
- Ads: pause is status only. Demo connections update local rows only. Google ads cannot be paused from AdPilot yet (message tells the user to do it in Google Ads). Budget presets use the existing guards (50% raise confirmation, `MAX_DAILY_BUDGET_INR`, rule ceiling, rule floor).
- Saved spend is always labelled an estimate (recent daily spend x 7).
