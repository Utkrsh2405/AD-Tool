# AI module

Code: `src/server/ai/{client,core}.ts`, `src/lib/ai/cost.ts`, UI `src/components/ai/ai-not-configured.tsx`, `SampleBadge` in `src/components/demo/demo-badge.tsx`.

## Calling it

```ts
import { generateStructured } from "@/server/ai/client";

const r = await generateStructured({
  orgId, feature: "catalog.title-rewrite",
  system: "You rewrite product titles for Indian shoppers. ...",   // keep STABLE (it is prompt-cached)
  user: JSON.stringify({ title, category }),                         // volatile part; no customer names/phones/emails
  schema: z.object({ title: z.string().max(150) }),
  maxTokens: 500,
  sampleFactory: () => ({ title: `${title} (sample rewrite)` }),     // REQUIRED, deterministic
});
if (r.ok) show(r.data, r.isSample && <SampleBadge />);
else toast(r.message); // r.error: CAP_REACHED | INVALID_OUTPUT | FAILED; r.sample is available for display (label it Sample)
```

Rules for features:
- Always show `<SampleBadge />` when `isSample` is true, and `<AiNotConfigured />` somewhere visible. Never present sample output as real AI.
- Ask the model for one JSON object; the wrapper adds that instruction, validates with zod, and retries once with the validation error ("repair").
- Never put PII in `user`/`system`; the module never logs prompts or replies.
- Anything AI-generated that changes ad accounts must still go through the normal approval flow.

## Cost control
- Monthly cap per org: `OrgSettings.config.ai.monthlyCapInr` (default Rs 500), summed from `AiUsage` for the current IST month (sample rows excluded).
- Checked BEFORE calling with a pessimistic estimate (call + repair). Over cap => `CAP_REACHED`, no request made.
- Every real or sample call writes an `AiUsage` row (tokens, `costInr` estimate at `AI_USD_INR`, default 88).
- System prompt is sent with `cache_control: ephemeral`; it only caches above the model's minimum prefix size, so put long, stable instructions there.
- `getAiUsageSummary(orgId)` returns `{spentInr, capInr, configured}` for a settings page.

## Configuration
- Key: env `ANTHROPIC_API_KEY` wins, else app setting `ai.anthropic` `{apiKey}` (read via `getSetting`; `settings/store.ts` `SettingMap` is closed, so the key is cast; add `"ai.anthropic": { apiKey: string }` there to type it, and a field on /settings/security).
- Model: env `ANTHROPIC_MODEL`, default `claude-sonnet-5-5` (good price/quality; `claude-opus-5-5` for harder tasks, `claude-haiku-5-5` for bulk).
- No key => `ok: true, isSample: true` with the caller's sample.

## Testing
`runStructured(deps, input)` in `core.ts` takes a fake `transport`; see `core.test.ts`. No network in tests.
