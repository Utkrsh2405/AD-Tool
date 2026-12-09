/** Types shared by the rules API (src/server/rules/api.ts) and UI. Type-only: safe on client and server. */
import type { RuleEntityType } from "@/lib/rules/catalogues";
import type { EntityRuleDraft } from "@/lib/rules/entity-templates";

export type ApiResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface RuleListItem {
  id: string;
  name: string;
  entityType: RuleEntityType;
  isEnabled: boolean;
  requireApproval: boolean;
  /** One plain-English line, ready to show under the name. */
  summary: string;
  lastRunAt: string | null;
  pendingCount: number;
  /** Present for PRODUCT / CREATIVE / AD rules. */
  draft?: EntityRuleDraft;
}

export interface DryRunItem {
  id: string;
  name: string;
  why: string;
  action: string;
  /** ESTIMATE of ad spend avoided over the next 7 days. Only for product exclusions. */
  estSavedSpend?: number;
}

export interface DryRunOutput {
  entityType: RuleEntityType;
  note: string;
  items: DryRunItem[];
  /** Estimated, not measured. */
  estSavedSpend: number;
  capPct?: number;
  capHit?: boolean;
  left: { id: string; name: string; text: string }[];
}

export interface RunOutput extends DryRunOutput { created: number; applied: number; pending: number }

export interface RuleHistoryItem {
  id: string;
  createdAt: string;
  entityName: string;
  entityId: string;
  status: string;
  message: string | null;
  action: string;
  triggers: string[];
  estSavedSpend: number | null;
}

export interface ExemptionItem { productId: string; title: string; note: string | null; createdAt: string }

export interface ProductHit { id: string; title: string; imageUrl: string | null }

export interface StoplossSummary {
  excludedCount: number;
  catalogSize: number;
  excludedPct: number;
  capPct: number;
  excluded: { id: string; title: string }[];
  pendingCount: number;
  /** Sum of estSavedSpend on APPLIED exclusions in the last 30 days. An ESTIMATE. */
  estSaved30d: number;
}
