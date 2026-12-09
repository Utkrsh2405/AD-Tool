import Anthropic from "@anthropic-ai/sdk";
import { db } from "@/server/db";
import { getSetting } from "@/server/settings/store";
import { DEFAULT_MODEL, monthStartIst } from "@/lib/ai/cost";
import { getOrgSettings } from "@/server/org-settings";
import { runStructured, type AiDeps, type AiResult, type GenerateInput, type Transport } from "./core";

export type { AiResult, GenerateInput } from "./core";

/**
 * Key lookup: env ANTHROPIC_API_KEY wins; else DB setting 'ai.anthropic' {apiKey}.
 * The SettingMap in settings/store.ts is closed (not owned by this module), so the key is cast.
 */
export async function resolveAnthropicKey(): Promise<string | null> {
  const env = process.env.ANTHROPIC_API_KEY?.trim();
  if (env) return env;
  const v = (await getSetting("ai.anthropic" as never)) as { apiKey?: string } | undefined;
  return v?.apiKey?.trim() || null;
}

export function modelId(): string {
  return process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL;
}

function anthropicTransport(apiKey: string): Transport {
  const client = new Anthropic({ apiKey, maxRetries: 1 });
  return async ({ model, system, user, maxTokens, timeoutMs }) => {
    const res = await client.messages.create(
      {
        model,
        max_tokens: maxTokens,
        // Stable system prompt is cached (effective only above the model's minimum cacheable size).
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: user }],
      },
      { timeout: timeoutMs },
    );
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return {
      text,
      usage: {
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
        cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
      },
    };
  };
}

async function monthlySpentInr(orgId: string): Promise<number> {
  const r = await db.aiUsage.aggregate({
    where: { orgId, createdAt: { gte: monthStartIst() }, isSample: false },
    _sum: { costInr: true },
  });
  return Number(r._sum.costInr ?? 0);
}

async function liveDeps(): Promise<AiDeps> {
  const key = await resolveAnthropicKey();
  return {
    transport: key ? anthropicTransport(key) : null,
    model: modelId(),
    getCapInr: async (orgId) => (await getOrgSettings(orgId)).ai.monthlyCapInr,
    getSpentInr: monthlySpentInr,
    record: async (row) => {
      await db.aiUsage.create({
        data: {
          orgId: row.orgId,
          feature: row.feature,
          model: row.model,
          inputTokens: row.usage.inputTokens,
          outputTokens: row.usage.outputTokens,
          costInr: row.costInr,
          isSample: row.isSample,
        },
      });
    },
  };
}

export async function isAiConfigured(): Promise<boolean> {
  return (await resolveAnthropicKey()) !== null;
}

/** Main entry point. See docs/AI_MODULE.md. */
export async function generateStructured<T>(input: GenerateInput<T>): Promise<AiResult<T>> {
  return runStructured(await liveDeps(), input);
}

export async function getAiUsageSummary(orgId: string) {
  const [spentInr, s] = await Promise.all([monthlySpentInr(orgId), getOrgSettings(orgId)]);
  return { spentInr, capInr: s.ai.monthlyCapInr, configured: await isAiConfigured() };
}
