import type { UtmTemplateSpec } from "./types";

export const DEFAULT_UTM: UtmTemplateSpec = {
  source: "{platform}",
  medium: "paid",
  campaign: "{campaign_name}",
  content: "{ad_name}",
};

export interface ResolvedUtm {
  source: string;
  medium: string;
  campaign: string;
  content: string;
  term?: string;
}

export interface UtmContext {
  platform: "meta" | "google";
  campaignName: string;
  adsetName?: string;
  adName?: string;
  /** YYYY-MM-DD; defaults to today (UTC). */
  date?: string;
}

/** Lowercase, words joined by "_" ; only a-z 0-9 _ - survive. */
export function slugToken(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "");
}

const TOKEN_RE = /\{(platform|campaign_name|adset_name|ad_name|date)\}/g;
const ANY_TOKEN_RE = /\{[a-z_]+\}/g;

function fill(tpl: string, vars: Record<string, string>): string {
  const replaced = tpl.replace(TOKEN_RE, (_m, k: string) => vars[k] ?? "");
  // Unknown {tokens} are dropped rather than leaking braces into URLs.
  return slugToken(replaced.replace(ANY_TOKEN_RE, ""));
}

export function resolveUtm(t: UtmTemplateSpec, ctx: UtmContext): ResolvedUtm {
  const vars: Record<string, string> = {
    platform: ctx.platform,
    campaign_name: ctx.campaignName,
    adset_name: ctx.adsetName ?? "",
    ad_name: ctx.adName ?? "",
    date: ctx.date ?? new Date().toISOString().slice(0, 10),
  };
  const out: ResolvedUtm = {
    source: fill(t.source, vars),
    medium: fill(t.medium, vars),
    campaign: fill(t.campaign, vars),
    content: fill(t.content, vars),
  };
  const term = t.term ? fill(t.term, vars) : "";
  if (term) out.term = term;
  return out;
}

function entries(utm: ResolvedUtm): [string, string][] {
  const e: [string, string][] = [
    ["utm_source", utm.source],
    ["utm_medium", utm.medium],
    ["utm_campaign", utm.campaign],
    ["utm_content", utm.content],
  ];
  if (utm.term) e.push(["utm_term", utm.term]);
  return e.filter(([, v]) => v !== "");
}

/**
 * Adds utm_* params to a URL. Existing query/hash are kept byte-for-byte; a utm_* key that is
 * already present is never added again (idempotent, and never overrides what the user typed).
 * Non-absolute / non-http URLs are returned unchanged.
 */
export function appendUtm(url: string, utm: ResolvedUtm): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return url;
  const have = new Set([...parsed.searchParams.keys()].map((k) => k.toLowerCase()));
  const add = entries(utm)
    .filter(([k]) => !have.has(k))
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  if (add.length === 0) return url;
  const hashAt = url.indexOf("#");
  const base = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const hash = hashAt >= 0 ? url.slice(hashAt) : "";
  const sep = !base.includes("?") ? "?" : base.endsWith("?") || base.endsWith("&") ? "" : "&";
  return `${base}${sep}${add.join("&")}${hash}`;
}

const META_TOKENS: Record<string, string> = {
  "{campaign_name}": "{{campaign.name}}",
  "{adset_name}": "{{adset.name}}",
  "{ad_name}": "{{ad.name}}",
};

/**
 * Meta `url_tags` string (no leading "?"). Takes the TEMPLATE (not resolved) so Meta can fill
 * its dynamic tokens per ad. {platform} becomes "facebook" for utm_source style values.
 * Static text is slugified; dynamic tokens are kept raw (braces must not be percent-encoded).
 */
export function metaUrlTags(t: UtmTemplateSpec, opts: { date?: string } = {}): string {
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const one = (tpl: string): string => {
    let out = "";
    let last = 0;
    const re = /\{[a-z_]+\}/g;
    let m: RegExpExecArray | null;
    const flush = (s: string) => {
      out += encodeURIComponent(s.toLowerCase().replace(/[^a-z0-9_-]+/g, "_"));
    };
    while ((m = re.exec(tpl))) {
      flush(tpl.slice(last, m.index));
      const tok = m[0];
      if (META_TOKENS[tok]) out += META_TOKENS[tok];
      else if (tok === "{platform}") out += "facebook";
      else if (tok === "{date}") out += date;
      last = m.index + tok.length;
    }
    flush(tpl.slice(last));
    return out;
  };
  const pairs: [string, string][] = [
    ["utm_source", one(t.source)],
    ["utm_medium", one(t.medium)],
    ["utm_campaign", one(t.campaign)],
    ["utm_content", one(t.content)],
  ];
  if (t.term) pairs.push(["utm_term", one(t.term)]);
  return pairs
    .filter(([, v]) => v !== "")
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}
