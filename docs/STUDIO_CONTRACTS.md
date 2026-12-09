# Ad Studios contracts (Meta Ads + Google Ads)

## Contracts (types + signatures)
- `src/lib/studio/meta-contract.ts` - `MetaCtx {connectionId, adAccountId}`, all Meta types, `MetaStudioApi` (one entry per connector function), `MetaAdvancedAdSetSpec`.
- `src/lib/studio/google-contract.ts` - `GoogleCtx`, `MerchantCtx`, `SearchCampaignAdvancedSpec`, `PmaxAdvancedSpec`, `ShoppingAdvancedSpec`, `GoogleStudioApi`.
- All inputs/outputs are JSON-serialisable; money is INR rupees (use `toMetaMinor` / `toMicros` only at the wire).
- Changing a contract: add optional fields only; if you must break one, tell the other builders via this file.

## Connector stubs (replace bodies; keep export names and signatures)
- `src/connectors/meta/studio/index.ts`, `src/connectors/google/studio/index.ts` export every function (stubs throw `not implemented: <name>`). Split into sibling files and re-export from index if you like. Each stub is typed as `Api["fn"]`, so a wrong signature fails `tsc`.
- Connectors never see demo connections. The SERVER layer (server actions / route handlers) checks `isDemoConnection` and simulates (persist to our DB, fake ids, `simulated: true`).

## Data models (prisma): AudienceDef, KeywordList, ProductPushRun, StudioUpload
- All org-scoped (`orgId`, cascade). Store COUNTS only for uploads; never raw or hashed PII in DB, logs or audit.
- AudienceDef.kind: META CUSTOMER_LIST|WEBSITE|ENGAGEMENT|CATALOG|LOOKALIKE|SAVED; GOOGLE CUSTOMER_MATCH|WEBSITE_VISITORS|CUSTOM_SEGMENT. `spec` = rules only.
- KeywordList.kind GROUPS|NEGATIVES. StudioUpload.status free string (PENDING|SENDING|DONE|FAILED).

## Campaign pipeline
- `MetaCampaignSpec.advanced`, `GoogleCampaignSpec.searchAdvanced / pmaxAdvanced / shoppingAdvanced` are optional and ride on `CampaignDraft` -> `publishDraft`. Writers must keep everything PAUSED, honour LAUNCH, caps and audit.
- Validators: `src/lib/studio/validate-meta.ts` (`validateMetaAdvanced`) and `validate-google.ts` (`validateGoogleAdvanced`) return plain-English problem strings; wired through `validateAdvancedSpec` in `src/server/campaigns/validate.ts`. Call it in the draft save/publish path.

## UI kit (`src/components/studio`, barrel `index.ts`)
Field, TagInput, ChipSelect, SectionCard, StudioStepper, SummaryPanel, MoneyInput, PreviewConfirm (type LAUNCH to go live, default "Create paused"), SimulatedBadge, SizeMeter (+`sizeTier`), DataTableLite, CsvDropzone (client-side parse via `src/lib/studio/csv.ts`), RepeatableList. Only semantic tokens (bg-card, text-muted, ...). For non-campaign writes (audiences, uploads, pushes) always route through PreviewConfirm without `allowLive`.

## File ownership
- Meta connector builder: `src/connectors/meta/studio/**`, `src/lib/studio/validate-meta.ts`.
- Google connector builder: `src/connectors/google/studio/**`, `src/lib/studio/validate-google.ts`.
- Meta UI builder: `src/app/(app)/meta-ads/**`, `src/server/studio/meta/**` (server actions, RBAC EDITOR+, audit, demo simulation).
- Google UI builder: `src/app/(app)/google-ads/**`, `src/server/studio/google/**`.
- Shared (change only additively): `src/components/studio/**`, `src/lib/studio/*-contract.ts`, `prisma/schema.prisma`, `src/components/shell/nav.ts`.

## Conventions
- Plain English, zero jargon; explain terms in one line. INR via `src/lib/format`; IST.
- Every write: `requireRole` EDITOR+ (see rbac.ts), `logAudit`, preview/confirm first, hashed PII only, simulated for demo.
- Google: no developer token anywhere. Meta API version from `META_API_VERSION` (v25.0); Google from `GOOGLE_ADS_API_VERSION` (v26).
- Add new test files to the `npm test` script in package.json.
- Nav: /meta-ads (g f), /google-ads (g j) under "Ad studios".
