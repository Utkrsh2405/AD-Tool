import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeBytes, detectFormat, parseDelimited, parseXml, parseJson, parseFeed, fieldCoverage } from "./parse";
import { evalTree, applyAttributeRules, applyFilters, validateCondition, type CondGroup } from "./rules";
import { suggestColumnMap, buildChannelRow, checkCompleteness, normalisePrice, normaliseAvailability, defaultChannelMap } from "./schema";
import { toSafeCsv, neutraliseFormula } from "./export";

test("csv: quotes, embedded newline, escaped quote, BOM, CRLF", () => {
  const r = parseDelimited('﻿id,title,desc\r\n1,"Shirt, blue","He said ""hi""\nline2"\r\n2,Plain,\r\n');
  assert.deepEqual(r.columns, ["id", "title", "desc"]);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0]!.title, "Shirt, blue");
  assert.equal(r.rows[0]!.desc, 'He said "hi"\nline2');
  assert.equal(r.errors.length, 0);
});

test("csv: malformed input never throws", () => {
  for (const s of ["", '"unterminated,1\n2', "a,b\n1,2,3,4\n5", "\u0000\u0001", ",,,\n,,,"]) {
    const r = parseDelimited(s);
    assert.ok(Array.isArray(r.rows));
  }
  assert.ok(parseDelimited('a,b\n"x,1').errors.length > 0);
  assert.ok(parseDelimited("a,b\n1,2,3").warnings.length > 0);
});

test("csv: huge cell is clipped, duplicate headers renamed, semicolons detected", () => {
  const r = parseDelimited(`a;a;b\n${"x".repeat(50000)};1;2`);
  assert.deepEqual(r.columns, ["a", "a_2", "b"]);
  assert.ok(r.rows[0]!.a.length <= 10_000);
  assert.ok(r.warnings.length >= 2);
});

test("tsv detection and decode of utf-16 / latin1", () => {
  assert.equal(detectFormat("id\ttitle\n1\tA"), "tsv");
  assert.equal(parseFeed("id\ttitle\n1\tA").rows[0]!.title, "A");
  const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("id,t\n1,₹", "utf16le")]);
  assert.ok(decodeBytes(u16).includes("₹"));
  assert.equal(decodeBytes(Buffer.from([0x63, 0x61, 0x66, 0xe9])), "café");
});

test("xml: RSS with g: namespace, CDATA, entities, no XXE", () => {
  const xml = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>
  <rss xmlns:g="http://base.google.com/ns/1.0"><channel>
  <item><g:id>A1</g:id><title><![CDATA[Tea & <b>Co</b>]]></title><g:price>499.00 INR</g:price><description>&x; &amp; &#8377;</description>
  <g:shipping><g:country>IN</g:country><g:price>0</g:price></g:shipping></item>
  <item><g:id>A2</g:id><title>Two</title></item></channel></rss>`;
  const r = parseXml(xml);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0]!.id, "A1");
  assert.equal(r.rows[0]!.title, "Tea & <b>Co</b>");
  assert.ok(r.rows[0]!.description.includes("&x;"));
  assert.ok(!r.rows[0]!.description.includes("root:"));
  assert.ok(r.rows[0]!.description.includes("₹"));
  assert.equal(r.rows[0]!.shipping_country, "IN");
  assert.ok(r.warnings.some((w) => w.includes("DOCTYPE")));
  assert.equal(parseXml("<a><b>").rows.length, 0);
  assert.ok(parseXml("<<<>>>").errors.length > 0);
});

test("xml: atom entries and billion-laughs style input is inert", () => {
  const r = parseXml(`<!DOCTYPE l [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><feed><entry><id>1</id><link href="https://x.in/p"/><title>&b;</title></entry></feed>`);
  assert.equal(r.rows[0]!.link, "https://x.in/p");
  assert.equal(r.rows[0]!.title, "&b;");
});

test("json: array, wrapper, shopify products.json, invalid", () => {
  assert.equal(parseJson('[{"id":1,"title":"A","price":{"amount":5}}]').rows[0]!["price.amount"], "5");
  assert.equal(parseJson('{"products":[{"id":1,"handle":"h","title":"T","vendor":"V","variants":[{"id":9,"sku":"S1","price":"10.00","title":"M"},{"id":10,"price":"11"}],"images":[{"src":"https://i/1.jpg"}]}]}').rows.length, 2);
  assert.equal(parseJson('{"products":[{"id":1,"handle":"h","title":"T","variants":[{"id":9,"price":"1"}]}]}', { origin: "https://s.in" }).rows[0]!.link, "https://s.in/products/h");
  assert.ok(parseJson("{nope").errors.length > 0);
  assert.ok(parseJson('{"a":1}').errors.length > 0);
});

test("parseFeed refuses html and empty", () => {
  assert.equal(parseFeed("<html><body>hi</body></html>").format, "unknown");
  assert.ok(parseFeed("").errors.length > 0);
});

test("field coverage", () => {
  const c = fieldCoverage(["a", "b"], [{ a: "1", b: "" }, { a: "2", b: "x" }]);
  assert.equal(c[0]!.pct, 1);
  assert.equal(c[1]!.pct, 0.5);
});

const tree = (rules: CondGroup["rules"], op: "AND" | "OR" = "AND"): CondGroup => ({ op, rules });

test("rules: comparisons, groups, empty matches all", () => {
  const row = { product_type: "Women Kurta", price: "₹1,299.00", brand: "" };
  assert.ok(evalTree(tree([]), row));
  assert.ok(evalTree(tree([{ field: "product_type", cmp: "contains", value: "kurta" }]), row));
  assert.ok(evalTree(tree([{ field: "price", cmp: "gt", value: "1000" }]), row));
  assert.ok(evalTree(tree([{ field: "brand", cmp: "is_empty" }]), row));
  assert.ok(!evalTree(tree([{ field: "price", cmp: "lt", value: "abc" }]), row));
  assert.ok(evalTree(tree([{ field: "brand", cmp: "not_empty" }, tree([{ field: "product_type", cmp: "starts_with", value: "women" }])], "OR"), row));
  assert.ok(evalTree(tree([{ field: "product_type", cmp: "matches", value: "^women" }]), row));
  assert.ok(!evalTree(tree([{ field: "product_type", cmp: "matches", value: "(a+)+$" }]), row));
});

test("validateCondition rejects bad shapes and slow regex", () => {
  assert.ok(!validateCondition(null).ok);
  assert.ok(!validateCondition({ op: "XOR", rules: [] }).ok);
  assert.ok(!validateCondition({ op: "AND", rules: [{ field: "", cmp: "equals" }] }).ok);
  assert.ok(!validateCondition({ op: "AND", rules: [{ field: "a", cmp: "matches", value: "(a+)+" }] }).ok);
  assert.ok(!validateCondition({ op: "AND", rules: [{ field: "a", cmp: "eval", value: "1" }] }).ok);
  assert.ok(validateCondition({ op: "AND", rules: [{ field: "a", cmp: "equals", value: "1" }] }).ok);
});

test("attribute rules: priority order, first match wins, templates, disabled", () => {
  const row = { product_type: "Women Kurta", title: "Blue Kurta" };
  const base = { priority: 0, isEnabled: true, setAttribute: "gender" };
  const rules = [
    { ...base, name: "low", priority: 20, condition: tree([{ field: "product_type", cmp: "contains", value: "kurta" }]), setValue: "unisex" },
    { ...base, name: "high", priority: 5, condition: tree([{ field: "product_type", cmp: "contains", value: "women" }]), setValue: "female" },
    { ...base, name: "off", priority: 1, isEnabled: false, condition: tree([]), setValue: "male" },
    { ...base, name: "tpl", setAttribute: "custom_label_0", condition: tree([]), setValue: "{title} / {missing}" },
  ];
  const r = applyAttributeRules(rules, row);
  assert.equal(r.row.gender, "female");
  assert.equal(r.row.custom_label_0, "Blue Kurta / ");
  assert.equal(r.applied.length, 2);
});

test("filters include/exclude in order", () => {
  const rows = [{ s: "ACTIVE", t: "a" }, { s: "DRAFT", t: "b" }, { s: "ACTIVE", t: "sample" }];
  const r = applyFilters(rows, [
    { mode: "include", tree: tree([{ field: "s", cmp: "equals", value: "active" }]) },
    { mode: "exclude", tree: tree([{ field: "t", cmp: "contains", value: "sample" }]) },
  ]);
  assert.equal(r.kept.length, 1);
  assert.deepEqual(r.steps.map((s) => s.after), [2, 1]);
});

test("schema: suggest, channel row, completeness", () => {
  const m = suggestColumnMap(["Title", "Vendor", "Variant SKU", "Image Src", "Body (HTML)", "price", "mystery"]);
  assert.equal(m.title, "Title");
  assert.equal(m.brand, "Vendor");
  assert.equal(m.price, "price");
  assert.equal(m.image_link, "Image Src");
  assert.equal(normalisePrice("1,299"), "1299.00 INR");
  assert.equal(normalisePrice("10 usd"), "10 USD");
  assert.equal(normaliseAvailability("5"), "in stock");
  const attrs = { id: "1", title: "T", description: "d", link: "https://x", image_link: "https://i", availability: "true", price: "10", brand: "B" };
  const row = buildChannelRow(attrs, "GOOGLE", defaultChannelMap("GOOGLE"));
  assert.equal(row.availability, "in stock");
  assert.equal(row.price, "10.00 INR");
  const c = checkCompleteness("META", [buildChannelRow(attrs, "META", defaultChannelMap("META"))], defaultChannelMap("META"), new Set(Object.keys(attrs)));
  assert.deepEqual(c.missingRequired, ["condition"]);
  assert.ok(!c.ready);
});

test("csv export neutralises formula injection", () => {
  assert.equal(neutraliseFormula("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(neutraliseFormula("+91 98"), "'+91 98");
  assert.equal(neutraliseFormula("@cmd"), "'@cmd");
  assert.equal(neutraliseFormula("-2+3"), "'-2+3");
  assert.equal(neutraliseFormula("-5"), "-5");
  assert.equal(neutraliseFormula("\tx"), "'\tx");
  const csv = toSafeCsv(["a", "b"], [{ a: '=HYPERLINK("x")', b: "ok, fine" }]);
  assert.equal(csv, `a,b\r\n"'=HYPERLINK(""x"")","ok, fine"`);
});
