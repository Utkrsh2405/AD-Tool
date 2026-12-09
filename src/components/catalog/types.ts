import type { RuleTree } from "@/lib/productsets";

export interface CatalogOption {
  id: string;
  platform: "META" | "GOOGLE";
  name: string;
  /** Google label slots already used by other sets on this catalog. */
  usedSlots: string[];
}

export interface TargetInput {
  catalogId: string;
  googleCustomLabel?: string;
  googleLabelValue?: string;
}

export interface SetInput {
  name: string;
  ruleTree: RuleTree;
  targets: TargetInput[];
  autoRefresh: boolean;
}

export interface Suggestions {
  tags: string[];
  productTypes: string[];
  vendors: string[];
  collections: string[];
}

export interface TemplateOption {
  key: string;
  name: string;
  description: string;
  tree: RuleTree;
  suggestedGoogleLabel?: string;
}

export interface PreviewSample {
  id: string;
  title: string;
  imageUrl: string | null;
  price: number;
  inStockPct: number;
}

export type PreviewResult =
  | { ok: true; count: number; total: number; sample: PreviewSample[] }
  | { ok: false; error: string };

export interface SyncView {
  id: string;
  platform: "META" | "GOOGLE";
  catalogName: string;
  status: string;
  lastPushedAt: string | null;
  lastError: string | null;
  pushedCount: number;
  googleCustomLabel: string | null;
  googleLabelValue: string | null;
}
