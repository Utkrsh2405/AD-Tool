import type { ZodType } from "zod";
import { checkCap, estimateCostInr, preflightCostInr, type Usage } from "@/lib/ai/cost";

export interface TransportRequest {
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  timeoutMs: number;
}
export interface TransportResponse {
  text: string;
  usage: Usage;
}
/** Seam: the real implementation calls Anthropic; tests pass a fake. */
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export interface AiDeps {
  transport: Transport | null; // null = no API key
  model: string;
  getCapInr(orgId: string): Promise<number>;
  getSpentInr(orgId: string): Promise<number>;
  record(row: {
    orgId: string;
    feature: string;
    model: string;
    usage: Usage;
    costInr: number;
    isSample: boolean;
  }): Promise<void>;
}

export interface GenerateInput<T> {
  orgId: string;
  feature: string;
  system: string;
  user: string;
  schema: ZodType<T>;
  maxTokens?: number;
  timeoutMs?: number;
  /** Deterministic output used when AI is not configured or unavailable. Required. */
  sampleFactory: () => T;
}

export type AiResult<T> =
  | { ok: true; data: T; isSample: boolean; costInr: number; note?: string }
  | { ok: false; error: "CAP_REACHED" | "INVALID_OUTPUT" | "FAILED"; message: string; sample: T };

function extractJson(text: string): unknown {
  const t = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(t);
  } catch {
    /* fall through */
  }
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("no JSON found");
}

function tryParse<T>(text: string, schema: ZodType<T>): { ok: true; data: T } | { ok: false; why: string } {
  try {
    const r = schema.safeParse(extractJson(text));
    return r.success
      ? { ok: true, data: r.data }
      : {
          ok: false,
          why: r.error.issues
            .slice(0, 5)
            .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
            .join("; "),
        };
  } catch (e) {
    return { ok: false, why: (e as Error).message };
  }
}

const sum = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheReadTokens: (a.cacheReadTokens ?? 0) + (b.cacheReadTokens ?? 0),
  cacheWriteTokens: (a.cacheWriteTokens ?? 0) + (b.cacheWriteTokens ?? 0),
});

const JSON_RULE = "\n\nRespond with a single JSON object only. No prose, no markdown fences.";

export async function runStructured<T>(deps: AiDeps, inp: GenerateInput<T>): Promise<AiResult<T>> {
  const maxTokens = inp.maxTokens ?? 2000;
  const timeoutMs = inp.timeoutMs ?? 60_000;

  if (!deps.transport) {
    const data = inp.sampleFactory();
    await deps.record({
      orgId: inp.orgId,
      feature: inp.feature,
      model: "sample",
      usage: { inputTokens: 0, outputTokens: 0 },
      costInr: 0,
      isSample: true,
    });
    return { ok: true, data, isSample: true, costInr: 0, note: "AI is not set up, so this is sample output." };
  }

  const [cap, spent] = await Promise.all([deps.getCapInr(inp.orgId), deps.getSpentInr(inp.orgId)]);
  // Worst case: initial call + one repair call.
  const est = preflightCostInr(deps.model, inp.system.length + inp.user.length, maxTokens) * 2;
  const decision = checkCap(spent, cap, est);
  if (!decision.allowed) {
    return { ok: false, error: "CAP_REACHED", message: decision.reason ?? "AI budget reached.", sample: inp.sampleFactory() };
  }

  const system = inp.system + JSON_RULE;
  let usage: Usage = { inputTokens: 0, outputTokens: 0 };
  const finish = async (): Promise<number> => {
    const costInr = estimateCostInr(deps.model, usage);
    await deps.record({ orgId: inp.orgId, feature: inp.feature, model: deps.model, usage, costInr, isSample: false });
    return costInr;
  };
  try {
    const first = await deps.transport({ model: deps.model, system, user: inp.user, maxTokens, timeoutMs });
    usage = sum(usage, first.usage);
    const p1 = tryParse(first.text, inp.schema);
    if (p1.ok) return { ok: true, data: p1.data, isSample: false, costInr: await finish() };

    const repairUser = `${inp.user}\n\nYour previous reply was not valid. Problem: ${p1.why}\nPrevious reply:\n${first.text.slice(0, 4000)}\n\nReturn corrected JSON only.`;
    const second = await deps.transport({ model: deps.model, system, user: repairUser, maxTokens, timeoutMs });
    usage = sum(usage, second.usage);
    const p2 = tryParse(second.text, inp.schema);
    const costInr = await finish();
    if (p2.ok) return { ok: true, data: p2.data, isSample: false, costInr };
    return {
      ok: false,
      error: "INVALID_OUTPUT",
      message: "The AI reply could not be understood. Please try again.",
      sample: inp.sampleFactory(),
    };
  } catch (e) {
    if (usage.inputTokens || usage.outputTokens) await finish().catch(() => {});
    // Never include prompt text in messages (may contain customer data).
    return {
      ok: false,
      error: "FAILED",
      message: `AI request failed (${(e as Error).name || "error"}). Please try again.`,
      sample: inp.sampleFactory(),
    };
  }
}
