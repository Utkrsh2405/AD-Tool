/** Pure feed parsers (CSV/TSV, XML/RSS with g: namespace, JSON). Never throw; problems are returned as errors/warnings. */

export type FeedFormat = "csv" | "tsv" | "xml" | "json" | "unknown";

export interface ParseResult {
  format: FeedFormat;
  columns: string[];
  rows: Record<string, string>[];
  errors: string[];
  warnings: string[];
  truncated: boolean;
}

export const MAX_ROWS = 50_000;
export const MAX_COLUMNS = 200;
export const MAX_CELL_CHARS = 10_000;
const MAX_XML_NODES = 600_000;
const MAX_XML_DEPTH = 40;

/** Decodes bytes honouring BOMs (UTF-8/16); invalid UTF-8 falls back to Windows-1252. */
export function decodeBytes(buf: Uint8Array): string {
  try {
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return new TextDecoder("utf-8").decode(buf.subarray(3));
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf.subarray(2));
    if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf.subarray(2));
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      return new TextDecoder("windows-1252").decode(buf);
    }
  } catch {
    return "";
  }
}

const stripBom = (s: string) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

/** Guesses the format from content (and optionally a content-type / file name). */
export function detectFormat(text: string, hint?: string): FeedFormat {
  const t = stripBom(text).trimStart();
  const h = (hint ?? "").toLowerCase();
  if (t.startsWith("<")) return /<html[\s>]|<!doctype html/i.test(t.slice(0, 500)) ? "unknown" : "xml";
  if (t.startsWith("{") || t.startsWith("[")) return "json";
  if (h.includes("xml") || h.endsWith(".xml")) return "xml";
  if (h.includes("json") || h.endsWith(".json")) return "json";
  if (!t) return "unknown";
  const first = t.slice(0, 4000).split(/\r?\n/, 1)[0] ?? "";
  const tabs = (first.match(/\t/g) ?? []).length;
  const commas = (first.match(/,/g) ?? []).length;
  const semis = (first.match(/;/g) ?? []).length;
  if (h.includes("tab-separated") || h.endsWith(".tsv")) return "tsv";
  if (tabs > 0 && tabs >= commas) return "tsv";
  if (commas > 0 || semis > 0 || h.includes("csv") || h.endsWith(".csv")) return "csv";
  return "unknown";
}

/** RFC 4180 style parser: quotes, escaped quotes, embedded newlines, CRLF. Returns raw string matrix. */
export function parseMatrix(text: string, delimiter: string, maxRows = MAX_ROWS + 1): { rows: string[][]; unterminatedQuote: boolean; truncated: boolean; cellsClipped: number } {
  const src = stripBom(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let clipped = 0;
  const pushCell = () => {
    if (cell.length > MAX_CELL_CHARS) { cell = cell.slice(0, MAX_CELL_CHARS); clipped++; }
    row.push(cell);
    cell = "";
  };
  const pushRow = () => {
    pushCell();
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { if (cell.length <= MAX_CELL_CHARS) cell += '"'; i++; }
        else inQuotes = false;
      } else if (cell.length <= MAX_CELL_CHARS) cell += c;
      continue;
    }
    if (c === '"' && cell === "") inQuotes = true;
    else if (c === delimiter) pushCell();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      pushRow();
      if (rows.length >= maxRows) return { rows, unterminatedQuote: false, truncated: true, cellsClipped: clipped };
    } else if (cell.length <= MAX_CELL_CHARS) cell += c;
  }
  const unterminatedQuote = inQuotes;
  if (cell !== "" || row.length > 0) pushRow();
  return { rows, unterminatedQuote, truncated: false, cellsClipped: clipped };
}

function cleanHeaders(raw: string[], warnings: string[]): string[] {
  const seen = new Map<string, number>();
  return raw.slice(0, MAX_COLUMNS).map((h, i) => {
    let name = h.replace(/\s+/g, " ").trim() || `column_${i + 1}`;
    const n = seen.get(name.toLowerCase()) ?? 0;
    seen.set(name.toLowerCase(), n + 1);
    if (n > 0) { warnings.push(`Column "${name}" appears more than once; the repeat was renamed.`); name = `${name}_${n + 1}`; }
    return name;
  });
}

export function parseDelimited(text: string, delimiter?: string): ParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  try {
    const t = stripBom(text);
    const first = t.split(/\r?\n/, 1)[0] ?? "";
    const delim = delimiter ?? (first.split("\t").length > first.split(",").length ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",");
    const m = parseMatrix(t, delim);
    const format: FeedFormat = delim === "\t" ? "tsv" : "csv";
    if (m.rows.length === 0) return { format, columns: [], rows: [], errors: ["The file is empty."], warnings, truncated: false };
    const columns = cleanHeaders(m.rows[0]!, warnings);
    const rows: Record<string, string>[] = [];
    let ragged = 0;
    for (const r of m.rows.slice(1, MAX_ROWS + 1)) {
      if (r.length !== m.rows[0]!.length) ragged++;
      const o: Record<string, string> = {};
      columns.forEach((c, i) => { o[c] = (r[i] ?? "").trim(); });
      rows.push(o);
    }
    if (m.unterminatedQuote) errors.push("A quote mark was never closed, so the last rows may be merged together.");
    if (ragged) warnings.push(`${ragged} row${ragged === 1 ? " has" : "s have"} a different number of columns than the header.`);
    if (m.cellsClipped) warnings.push(`${m.cellsClipped} very long value${m.cellsClipped === 1 ? " was" : "s were"} shortened.`);
    if (m.rows[0]!.length > MAX_COLUMNS) warnings.push(`Only the first ${MAX_COLUMNS} columns are used.`);
    const truncated = m.truncated || m.rows.length - 1 > MAX_ROWS;
    if (truncated) warnings.push(`Only the first ${MAX_ROWS.toLocaleString("en-IN")} rows are used.`);
    if (rows.length === 0) errors.push("The file has a header but no product rows.");
    return { format, columns, rows, errors, warnings, truncated };
  } catch {
    return { format: "csv", columns: [], rows: [], errors: ["We could not read this file as CSV."], warnings, truncated: false };
  }
}

// ---------- XML ----------
interface XNode { name: string; attrs: Record<string, string>; text: string; children: XNode[] }

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e: string) => {
    const l = e.toLowerCase();
    if (l === "amp") return "&";
    if (l === "lt") return "<";
    if (l === "gt") return ">";
    if (l === "quot") return '"';
    if (l === "apos") return "'";
    const code = l.startsWith("#x") ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
    return Number.isFinite(code) && code > 8 && code < 0x110000 && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : m;
  });
}

const local = (n: string) => n.slice(n.indexOf(":") + 1).toLowerCase();

function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(s)) && n++ < 50) out[local(m[1]!)] = decodeEntities(m[2] ?? m[3] ?? "");
  return out;
}

/** Tolerant XML reader. DOCTYPE/entity declarations are skipped, never expanded (no XXE). */
function readXml(text: string, warnings: string[]): XNode {
  const root: XNode = { name: "#root", attrs: {}, text: "", children: [] };
  const stack: XNode[] = [root];
  let pos = 0;
  let nodes = 0;
  const s = stripBom(text);
  while (pos < s.length) {
    const lt = s.indexOf("<", pos);
    const cur = stack[stack.length - 1]!;
    if (lt < 0) { cur.text += decodeEntities(s.slice(pos)); break; }
    if (lt > pos) cur.text += decodeEntities(s.slice(pos, lt));
    if (s.startsWith("<!--", lt)) { const e = s.indexOf("-->", lt + 4); pos = e < 0 ? s.length : e + 3; continue; }
    if (s.startsWith("<![CDATA[", lt)) { const e = s.indexOf("]]>", lt + 9); cur.text += s.slice(lt + 9, e < 0 ? s.length : e); pos = e < 0 ? s.length : e + 3; continue; }
    if (s.startsWith("<?", lt)) { const e = s.indexOf("?>", lt + 2); pos = e < 0 ? s.length : e + 2; continue; }
    if (s.startsWith("<!", lt)) {
      let depth = 0;
      let i = lt + 2;
      for (; i < s.length; i++) { const ch = s[i]; if (ch === "[") depth++; else if (ch === "]") depth--; else if (ch === ">" && depth <= 0) break; }
      const w = "A DOCTYPE section was ignored for safety.";
      if (!warnings.includes(w)) warnings.push(w);
      pos = i + 1;
      continue;
    }
    const gt = s.indexOf(">", lt + 1);
    if (gt < 0) { warnings.push("The file ends in the middle of a tag."); break; }
    const inner = s.slice(lt + 1, gt);
    pos = gt + 1;
    if (inner.startsWith("/")) {
      const nm = local(inner.slice(1).trim());
      for (let i = stack.length - 1; i > 0; i--) if (local(stack[i]!.name) === nm) { stack.length = i; break; }
      continue;
    }
    const selfClose = inner.endsWith("/");
    const body = selfClose ? inner.slice(0, -1) : inner;
    const sp = body.search(/\s/);
    const name = (sp < 0 ? body : body.slice(0, sp)).trim();
    if (!name) continue;
    if (++nodes > MAX_XML_NODES) { warnings.push("The file is very large; reading stopped early."); break; }
    const node: XNode = { name, attrs: sp < 0 ? {} : parseAttrs(body.slice(sp)), text: "", children: [] };
    cur.children.push(node);
    if (!selfClose) {
      if (stack.length >= MAX_XML_DEPTH) { warnings.push("The file is nested too deeply; deeper content was ignored."); continue; }
      stack.push(node);
    }
  }
  return root;
}

function flattenNode(n: XNode, prefix: string, out: Record<string, string>) {
  for (const c of n.children) {
    const key = prefix ? `${prefix}_${local(c.name)}` : local(c.name);
    if (c.children.length) { flattenNode(c, key, out); continue; }
    let v = c.text.trim();
    if (!v && c.attrs.href) v = c.attrs.href;
    if (v.length > MAX_CELL_CHARS) v = v.slice(0, MAX_CELL_CHARS);
    out[key] = key in out && out[key] ? `${out[key]}, ${v}` : v;
  }
}

function findItems(n: XNode, name: string, acc: XNode[]) {
  for (const c of n.children) {
    if (local(c.name) === name) acc.push(c);
    else findItems(c, name, acc);
    if (acc.length > MAX_ROWS) return;
  }
}

export function parseXml(text: string): ParseResult {
  const warnings: string[] = [];
  try {
    const root = readXml(text, warnings);
    let items: XNode[] = [];
    for (const name of ["item", "entry", "product"]) {
      items = [];
      findItems(root, name, items);
      if (items.length) break;
    }
    if (items.length === 0) return { format: "xml", columns: [], rows: [], errors: ["We could not find any products in this XML (expected item, entry or product elements)."], warnings, truncated: false };
    const truncated = items.length > MAX_ROWS;
    const colSet = new Set<string>();
    const rows = items.slice(0, MAX_ROWS).map((it) => {
      const o: Record<string, string> = {};
      flattenNode(it, "", o);
      for (const k of Object.keys(o)) if (colSet.size < MAX_COLUMNS) colSet.add(k);
      return o;
    });
    const columns = [...colSet];
    const norm = rows.map((r) => { const o: Record<string, string> = {}; for (const c of columns) o[c] = r[c] ?? ""; return o; });
    if (truncated) warnings.push(`Only the first ${MAX_ROWS.toLocaleString("en-IN")} products are used.`);
    return { format: "xml", columns, rows: norm, errors: [], warnings, truncated };
  } catch {
    return { format: "xml", columns: [], rows: [], errors: ["We could not read this file as XML."], warnings, truncated: false };
  }
}

// ---------- JSON ----------
function scalar(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.slice(0, MAX_CELL_CHARS);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

function flattenJson(o: unknown, prefix: string, out: Record<string, string>, depth: number) {
  if (o === null || typeof o !== "object") { if (prefix) out[prefix] = scalar(o); return; }
  if (Array.isArray(o)) {
    if (o.every((x) => x === null || typeof x !== "object")) { out[prefix] = o.map(scalar).filter(Boolean).join(", ").slice(0, MAX_CELL_CHARS); return; }
    if (depth < 3 && o[0] && typeof o[0] === "object") flattenJson(o[0], prefix, out, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_COLUMNS) return;
    if (v && typeof v === "object" && depth >= 3) continue;
    flattenJson(v, prefix ? `${prefix}.${k}` : k, out, depth + 1);
  }
}

export function parseJson(text: string, opts?: { origin?: string }): ParseResult {
  const warnings: string[] = [];
  let data: unknown;
  try {
    data = JSON.parse(stripBom(text));
  } catch {
    return { format: "json", columns: [], rows: [], errors: ["This is not valid JSON."], warnings, truncated: false };
  }
  try {
    let list: unknown[] | null = null;
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === "object") {
      const d = data as Record<string, unknown>;
      for (const k of ["products", "items", "data", "rows", "results", "entries"]) if (Array.isArray(d[k])) { list = d[k] as unknown[]; break; }
    }
    if (!list) return { format: "json", columns: [], rows: [], errors: ["We could not find a list of products in this JSON."], warnings, truncated: false };
    const out: Record<string, string>[] = [];
    for (const p of list) {
      if (out.length >= MAX_ROWS) break;
      if (!p || typeof p !== "object" || Array.isArray(p)) continue;
      const rec = p as Record<string, unknown>;
      if (Array.isArray(rec.variants) && rec.variants.length && typeof rec.handle === "string") {
        // Shopify products.json: one row per variant.
        const img = Array.isArray(rec.images) && rec.images[0] && typeof rec.images[0] === "object" ? scalar((rec.images[0] as Record<string, unknown>).src) : "";
        for (const v of rec.variants as Record<string, unknown>[]) {
          if (out.length >= MAX_ROWS) break;
          out.push({
            id: scalar(v.sku) || scalar(v.id),
            item_group_id: scalar(rec.id),
            title: scalar(rec.title),
            description: scalar(rec.body_html).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 5000),
            brand: scalar(rec.vendor),
            product_type: scalar(rec.product_type),
            tags: Array.isArray(rec.tags) ? rec.tags.map(scalar).join(", ") : scalar(rec.tags),
            price: scalar(v.price),
            sku: scalar(v.sku),
            availability: v.available === false ? "out of stock" : "in stock",
            image_link: img,
            link: opts?.origin ? `${opts.origin}/products/${scalar(rec.handle)}` : scalar(rec.handle),
            variant_title: scalar(v.title),
          });
        }
        continue;
      }
      const o: Record<string, string> = {};
      flattenJson(rec, "", o, 0);
      out.push(o);
    }
    const colSet = new Set<string>();
    for (const r of out) for (const k of Object.keys(r)) if (colSet.size < MAX_COLUMNS) colSet.add(k);
    const columns = [...colSet];
    const rows = out.map((r) => { const o: Record<string, string> = {}; for (const c of columns) o[c] = r[c] ?? ""; return o; });
    if (rows.length === 0) return { format: "json", columns, rows, errors: ["The list of products is empty."], warnings, truncated: false };
    return { format: "json", columns, rows, errors: [], warnings, truncated: list.length > MAX_ROWS };
  } catch {
    return { format: "json", columns: [], rows: [], errors: ["We could not read this JSON."], warnings, truncated: false };
  }
}

/** Parses text in any supported format. `hint` may be a content-type or file name. */
export function parseFeed(text: string, hint?: string, opts?: { origin?: string }): ParseResult {
  const fmt = detectFormat(text, hint);
  if (fmt === "xml") return parseXml(text);
  if (fmt === "json") return parseJson(text, opts);
  if (fmt === "csv" || fmt === "tsv") return parseDelimited(text, fmt === "tsv" ? "\t" : undefined);
  return { format: "unknown", columns: [], rows: [], errors: ["We could not tell what kind of file this is. Use CSV, TSV, XML (Google/RSS feed) or JSON."], warnings: [], truncated: false };
}

/** Per-column share of non-empty values (0-1). */
export function fieldCoverage(columns: string[], rows: Record<string, string>[]): { field: string; filled: number; pct: number }[] {
  return columns.map((c) => {
    const filled = rows.reduce((n, r) => n + ((r[c] ?? "").trim() ? 1 : 0), 0);
    return { field: c, filled, pct: rows.length ? filled / rows.length : 0 };
  });
}
