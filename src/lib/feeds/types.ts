import type { AttrRule, CondGroup, FeedFilterConfig } from "./rules";
import type { Channel, Completeness } from "./schema";

export type SourceKind = "SHOPIFY" | "URL" | "CSV";

export interface FeedSummary {
  id: string;
  name: string;
  sourceKind: SourceKind;
  /** Display only: store domain, URL host or file note. Never the raw CSV. */
  sourceLabel: string;
  status: string;
  lastFetchAt: string | null;
  lastRowCount: number | null;
  createdAt: string;
}

export interface FeedLogRow { id: string; step: string; level: string; message: string; createdAt: string; detail?: unknown }

export interface FeedConfig {
  filters: FeedFilterConfig[];
  /** attribute -> raw column */
  sourceMap: Record<string, string>;
  /** channel field -> attribute */
  googleMap: Record<string, string>;
  metaMap: Record<string, string>;
  rules: AttrRule[];
}

export interface PipelineResult {
  total: number;
  kept: number;
  columns: string[];
  rawSample: Record<string, string>[];
  filterSteps: { description: string; before: number; after: number }[];
  attrSample: Record<string, string>[];
  appliedRules: number;
  channel?: Channel;
  channelColumns?: string[];
  channelSample?: Record<string, string>[];
  completeness?: Completeness;
  warnings: string[];
  errors: string[];
}

export type { AttrRule, CondGroup, FeedFilterConfig };

export interface ParseSummary {
  parseId: string;
  inputUrl: string;
  fetchedUrl: string;
  format: string;
  rowCount: number;
  bytes: number;
  columns: string[];
  coverage: { field: string; filled: number; pct: number }[];
  sample: Record<string, string>[];
  errors: string[];
  warnings: string[];
  truncated: boolean;
  usedStoreFallback: boolean;
  createdAt: string;
}

export type ActionResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
