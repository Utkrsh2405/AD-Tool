"use server";

import { parseDraftSpec } from "@/lib/campaigns/spec";
import type { CampaignDraftSpec, PublishResult } from "@/lib/campaigns/types";
import { buildDraftSpec, type BuilderForm } from "@/components/meta-studio/build-spec";
import { logAudit } from "../audit";
import { saveDraft, publishDraft } from "../campaigns/drafts";
import { estimateWorstCase, validateAdvancedSpec } from "../campaigns/validate";
import { fail, guard, ok } from "./context";
import type { Res } from "./types";

export interface DraftSaveInfo { draftId: string; problems: string[]; worstCaseInr: number; worstCaseNote: string; nominalPerDay: number }

function summarise(spec: CampaignDraftSpec): { problems: string[]; worst: ReturnType<typeof estimateWorstCase> } {
  const parsed = parseDraftSpec(spec);
  const problems = [...(parsed.ok ? [] : parsed.errors.map((e) => e.message)), ...validateAdvancedSpec(spec)];
  return { problems: [...new Set(problems)], worst: estimateWorstCase(spec) };
}

export interface FormCheck { problems: string[]; worstCaseInr: number; worstCaseNote: string; nominalPerDay: number }

/** Live check while the form is edited: plain-English problems and the worst-case spend. Saves nothing. */
export async function checkMetaFormAction(accountId: string | undefined, form: BuilderForm): Promise<Res<FormCheck>> {
  const g = await guard(accountId, null);
  if (!g.ok) return fail(g.error);
  const s = summarise(buildDraftSpec(form, g.acct.id, { live: false }));
  return ok({ problems: s.problems, worstCaseInr: s.worst.total ?? s.worst.perDay, worstCaseNote: s.worst.note, nominalPerDay: s.worst.nominalPerDay });
}

/** Saves the builder as a CampaignDraft (the draft schema keeps the Ad Studio `advanced` block). */
export async function saveMetaDraftAction(accountId: string | undefined, input: { draftId?: string; form: BuilderForm; partial: boolean }): Promise<Res<DraftSaveInfo>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  const spec = buildDraftSpec(input.form, g.acct.id, { live: false });
  const r = await saveDraft({ id: input.draftId, spec, name: spec.name, partial: input.partial });
  if (!r.ok) return fail(r.errors[0]?.message ?? "We could not save this campaign.");
  const s = summarise(spec);
  if (!input.partial) await logAudit({ orgId: g.org.orgId, userId: g.org.userId, action: "meta.studio.draft.save", entity: "CampaignDraft", entityId: r.id, after: { name: spec.name, budget: spec.meta?.budget, simulated: g.acct.demo } });
  return ok({ draftId: r.id, problems: s.problems, worstCaseInr: s.worst.total ?? s.worst.perDay, worstCaseNote: s.worst.note, nominalPerDay: s.worst.nominalPerDay });
}

/** Saves a final, validated copy and publishes it. Paused unless `live` (the screen makes the person type LAUNCH first). */
export async function publishMetaDraftAction(accountId: string | undefined, input: { draftId?: string; form: BuilderForm; confirmLive?: string; confirmedWorstCase: number }): Promise<Res<{ draftId: string; results: PublishResult[]; paused: boolean; simulated: boolean }>> {
  const g = await guard(accountId);
  if (!g.ok) return fail(g.error);
  // Both money confirmations come from the person (typed text and the spend figure they saw); publishDraft checks them.
  const live = input.confirmLive === "LAUNCH";
  if (input.confirmLive !== undefined && !live) return fail("Type LAUNCH exactly to start spending, or choose to create it paused.");
  if (typeof input.confirmedWorstCase !== "number" || !Number.isFinite(input.confirmedWorstCase)) return fail("Please review the most this could spend, then confirm.");
  const spec = buildDraftSpec(input.form, g.acct.id, { live });
  const s = summarise(spec);
  if (s.problems.length) return fail(s.problems[0]);
  const saved = await saveDraft({ id: input.draftId, spec, name: spec.name, partial: false });
  if (!saved.ok) return fail(saved.errors[0]?.message ?? "We could not save this campaign.");
  const out = await publishDraft(saved.id, { confirmedWorstCase: input.confirmedWorstCase, confirmLive: input.confirmLive });
  if (!out.ok) return fail(out.error ?? out.results.find((r) => r.error)?.error ?? "Publishing did not finish. Open Campaigns to retry the missing parts.");
  return ok({ draftId: saved.id, results: out.results, paused: !live, simulated: g.acct.demo });
}
