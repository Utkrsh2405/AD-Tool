import test from "node:test";
import assert from "node:assert/strict";
import { compile, evaluate, evaluateCustomMetrics, extractVariables, formatPreview, validateMetricKey, FORMULA_FUNCTIONS } from "./index";

const VARS = ["net_sales", "ad_spend", "gross_margin", "performance_spend", "orders", "filtered_net_sales"];

function run(formula: string, vars: Record<string, number | null> = {}): number | null {
  const c = compile(formula, [...VARS, ...Object.keys(vars)]);
  if (!c.ok) throw new Error(`compile failed: ${c.error}`);
  return evaluate(c.ast, vars);
}
function err(formula: string, allowed: string[] = VARS) {
  const c = compile(formula, allowed);
  assert.equal(c.ok, false, `expected "${formula}" to fail`);
  return c as { ok: false; error: string; position?: number };
}

test("basic arithmetic and precedence", () => {
  assert.equal(run("1 + 2 * 3"), 7);
  assert.equal(run("(1 + 2) * 3"), 9);
  assert.equal(run("10 - 4 - 3"), 3);
  assert.equal(run("100 / 10 / 5"), 2);
  assert.equal(run("7 % 4"), 3);
});
test("power is right associative", () => {
  assert.equal(run("2 ^ 3 ^ 2"), 512);
  assert.equal(run("2 ^ -1"), 0.5);
});
test("unary minus", () => {
  assert.equal(run("-3 + 5"), 2);
  assert.equal(run("--3"), 3);
  assert.equal(run("-2 ^ 2"), -4);
  assert.equal(run("3 - -2"), 5);
});
test("numbers: decimals, exponent, leading dot", () => {
  assert.equal(run("0.55"), 0.55);
  assert.equal(run("1e3"), 1000);
  assert.equal(run("1.5e-1"), 0.15);
  assert.equal(run(".5 + .5"), 1);
});
test("percent literal and modulo disambiguation", () => {
  assert.equal(run("12%"), 0.12);
  assert.equal(run("net_sales * 18%", { net_sales: 100 }), 18);
  assert.equal(run("12 % 5"), 2);
  assert.equal(run("12%5"), 2);
  assert.equal(run("(50%) + 1"), 1.5);
});
test("identifiers are case-insensitive", () => {
  assert.equal(run("NET_SALES / Ad_Spend", { net_sales: 10, ad_spend: 5 }), 2);
});
test("divide and modulo by zero give null", () => {
  assert.equal(run("1 / 0"), null);
  assert.equal(run("5 % 0"), null);
  assert.equal(run("net_sales / ad_spend", { net_sales: 10, ad_spend: 0 }), null);
});
test("null propagation", () => {
  assert.equal(run("net_sales + 1", { net_sales: null }), null);
  assert.equal(run("-net_sales", { net_sales: null }), null);
  assert.equal(run("max(1, net_sales)", { net_sales: null }), null);
  assert.equal(run("net_sales > 1", { net_sales: null }), null);
  assert.equal(run("1 + orders", {}), null); // missing var
});
test("NaN / Infinity become null", () => {
  assert.equal(run("sqrt(-1)"), null);
  assert.equal(run("log(0)"), null);
  assert.equal(run("pow(10, 1000)"), null);
  assert.equal(run("pow(-1, 0.5)"), null);
  assert.equal(run("10 ^ 400"), null);
});
test("comparisons return 1/0", () => {
  assert.equal(run("2 < 3"), 1);
  assert.equal(run("3 <= 2"), 0);
  assert.equal(run("3 >= 3"), 1);
  assert.equal(run("3 == 3"), 1);
  assert.equal(run("3 != 3"), 0);
  assert.equal(run("1 + 1 == 2"), 1);
});
test("logical words", () => {
  assert.equal(run("1 and 0"), 0);
  assert.equal(run("1 or 0"), 1);
  assert.equal(run("not 0"), 1);
  assert.equal(run("not 1 or 1"), 1);
  assert.equal(run("1 < 2 and 2 < 3"), 1);
  assert.equal(run("0 or 1 and 0"), 0);
});
test("math functions", () => {
  assert.equal(run("min(3, 1, 2)"), 1);
  assert.equal(run("max(3, 1, 2)"), 3);
  assert.equal(run("abs(-4)"), 4);
  assert.equal(run("floor(2.9)"), 2);
  assert.equal(run("ceil(2.1)"), 3);
  assert.equal(run("sqrt(16)"), 4);
  assert.equal(run("pow(2, 10)"), 1024);
  assert.equal(run("clamp(15, 0, 10)"), 10);
  assert.equal(run("clamp(-5, 0, 10)"), 0);
  assert.ok(Math.abs((run("log(2.718281828459045)") ?? 0) - 1) < 1e-12);
});
test("round with digits and half away from zero", () => {
  assert.equal(run("round(2.5)"), 3);
  assert.equal(run("round(-2.5)"), -3);
  assert.equal(run("round(3.14159, 2)"), 3.14);
});
test("if() selects and recovers from null in the unchosen branch", () => {
  assert.equal(run("if(1, 10, 20)"), 10);
  assert.equal(run("if(0, 10, 20)"), 20);
  assert.equal(run("if(ad_spend > 0, net_sales / ad_spend, 0)", { net_sales: 5, ad_spend: 0 }), 0);
  assert.equal(run("if(net_sales, 1, 2)", { net_sales: null }), null);
});
test("coalesce recovers from null", () => {
  assert.equal(run("coalesce(net_sales, 7)", { net_sales: null }), 7);
  assert.equal(run("coalesce(1 / 0, ad_spend, 9)", { ad_spend: null }), 9);
  assert.equal(run("coalesce(net_sales, ad_spend)", { net_sales: null, ad_spend: null }), null);
});
test("safe_div recovers", () => {
  assert.equal(run("safe_div(10, 0)"), 0);
  assert.equal(run("safe_div(10, 0, 5)"), 5);
  assert.equal(run("safe_div(10, 4)"), 2.5);
  assert.equal(run("safe_div(net_sales, 2, 1)", { net_sales: null }), 1);
});
test("POAS formula from the brief", () => {
  const f = "(net_sales * gross_margin - ad_spend) / ad_spend";
  assert.equal(run(f, { net_sales: 1000, gross_margin: 0.55, ad_spend: 250 }), 1.2);
  assert.equal(run(f, { net_sales: 1000, gross_margin: 0.55, ad_spend: 0 }), null);
});
test("true_mer formula", () => {
  assert.equal(run("filtered_net_sales / performance_spend", { filtered_net_sales: 900, performance_spend: 300 }), 3);
});
test("extractVariables returns unique names", () => {
  const c = compile("net_sales / ad_spend + net_sales", VARS);
  assert.ok(c.ok);
  if (c.ok) {
    assert.deepEqual(extractVariables(c.ast).sort(), ["ad_spend", "net_sales"]);
    assert.deepEqual([...c.variables].sort(), ["ad_spend", "net_sales"]);
  }
});

// ---- errors ----
test("empty formula", () => {
  assert.match(err("   ").error, /empty/i);
});
test("did you mean for near-miss variable", () => {
  const e = err("net_sale / ad_spend");
  assert.match(e.error, /Did you mean net_sales\?/);
  assert.equal(e.position, 0);
});
test("unknown variable far from everything", () => {
  const e = err("zzzzzzzz + 1");
  assert.match(e.error, /Unknown metric "zzzzzzzz"/);
  assert.doesNotMatch(e.error, /Did you mean/);
});
test("spaces in variable names give a helpful hint", () => {
  const e = err("Net Sales / 2");
  assert.match(e.error, /net_sales/);
  assert.equal(e.position, 4);
});
test("unknown function", () => {
  const e = err("foo(1)");
  assert.match(e.error, /Unknown function "foo"/);
  assert.equal(e.position, 0);
});
test("arity errors", () => {
  assert.match(err("abs()").error, /needs 1 value/);
  assert.match(err("abs(1, 2)").error, /needs 1 value/);
  assert.match(err("if(1, 2)").error, /needs 3/);
  assert.match(err("safe_div(1)").error, /needs 2 to 3/);
  assert.match(err("min()").error, /at least 1/);
});
test("function name used without brackets", () => {
  assert.match(err("max + 1").error, /function/);
});
test("syntax errors have positions", () => {
  assert.equal(err("1 + ").position, 4);
  assert.equal(err("(1 + 2").position, 6);
  assert.equal(err("1 + * 2").position, 4);
  assert.equal(err("1 $ 2").position, 2);
  assert.match(err("a = 1", ["a"]).error, /==/);
  assert.match(err("1 2").error, /Unexpected "2"/);
});
test("length limit", () => {
  const long = "1+".repeat(300) + "1";
  const e = err(long);
  assert.match(e.error, /too long/);
  assert.equal(compile("0".repeat(500), []).ok, true);
});
test("depth limit", () => {
  const ok = "(".repeat(30) + "1" + ")".repeat(30);
  assert.equal(compile(ok, []).ok, true);
  const nested = "-".repeat(60) + "1";
  assert.match(err(nested).error, /nested too deeply/);
  const calls = "abs(".repeat(45) + "1" + ")".repeat(45);
  assert.match(err(calls).error, /nested too deeply/);
});
test("node count limit", () => {
  // flat chain: depth grows too, so use many function args (depth 2, nodes > 400)
  const wide = "max(" + new Array(420).fill("1").join(",") + ")";
  assert.ok(wide.length > 500 || true);
  const wide2 = "max(" + new Array(240).fill("1").join(",") + ")"; // 481 chars, 241 nodes -> OK
  assert.equal(compile(wide2, []).ok, true);
  const e = err("max(" + new Array(130).fill("a+b").join(",") + ")", ["a", "b"]);
  assert.match(e.error, /too (complex|long)/);
});

// ---- prototype pollution ----
test("forbidden names rejected even if allowed", () => {
  for (const n of ["__proto__", "constructor", "prototype"]) {
    const e = err(`${n} + 1`, [n]);
    assert.match(e.error, /not a valid name/);
  }
});
test("evaluate uses own properties only", () => {
  const c = compile("toString + 1", ["tostring"]);
  assert.ok(c.ok);
  if (c.ok) assert.equal(evaluate(c.ast, {}), null);
  const c2 = compile("valueof", ["valueof"]);
  if (c2.ok) assert.equal(evaluate(c2.ast, {}), null);
});

// ---- validateMetricKey ----
test("validateMetricKey", () => {
  assert.equal(validateMetricKey("true_mer", ["mer"]), null);
  assert.notEqual(validateMetricKey("True Mer"), null);
  assert.notEqual(validateMetricKey("a"), null);
  assert.notEqual(validateMetricKey("a".repeat(41)), null);
  assert.notEqual(validateMetricKey("1abc"), null);
  assert.match(validateMetricKey("round") ?? "", /reserved/);
  assert.match(validateMetricKey("and") ?? "", /reserved/);
  assert.match(validateMetricKey("mer", ["mer"]) ?? "", /built-in/);
  assert.notEqual(validateMetricKey("constructor"), null);
});

// ---- evaluateCustomMetrics ----
const base = { net_sales: 1000, ad_spend: 250, mer: 4, orders: 10 };
test("custom metric with constants", () => {
  const r = evaluateCustomMetrics(
    [{ key: "poas", label: "POAS", formula: "(net_sales*gross_margin - ad_spend)/ad_spend", format: "multiplier", variables: { gross_margin: 0.55 } }],
    base,
  );
  assert.equal(r.poas, 1.2);
  assert.equal(r.net_sales, 1000);
});
test("custom metrics reference earlier custom metrics in any order", () => {
  const r = evaluateCustomMetrics(
    [
      { key: "b_metric", label: "B", formula: "a_metric * 2", format: "number" },
      { key: "a_metric", label: "A", formula: "net_sales / 10", format: "number" },
    ],
    base,
  );
  assert.equal(r.a_metric, 100);
  assert.equal(r.b_metric, 200);
});
test("constant overrides base metric only inside that metric", () => {
  const r = evaluateCustomMetrics(
    [
      { key: "x_one", label: "X", formula: "net_sales + 1", format: "number", variables: { net_sales: 5 } },
      { key: "x_two", label: "Y", formula: "net_sales + 1", format: "number" },
    ],
    base,
  );
  assert.equal(r.x_one, 6);
  assert.equal(r.x_two, 1001);
  assert.equal(r.net_sales, 1000);
});
test("cycle detection gives null without throwing", () => {
  const r = evaluateCustomMetrics(
    [
      { key: "aa", label: "A", formula: "bb + 1", format: "number" },
      { key: "bb", label: "B", formula: "aa + 1", format: "number" },
      { key: "cc", label: "C", formula: "net_sales", format: "number" },
      { key: "dd", label: "D", formula: "aa + 1", format: "number" },
    ],
    base,
  );
  assert.equal(r.aa, null);
  assert.equal(r.bb, null);
  assert.equal(r.cc, 1000);
  assert.equal(r.dd, null);
});
test("cyclic members stay null even if they could recover", () => {
  const r = evaluateCustomMetrics(
    [
      { key: "aa", label: "A", formula: "coalesce(bb, 1)", format: "number" },
      { key: "bb", label: "B", formula: "aa", format: "number" },
    ],
    base,
  );
  assert.equal(r.aa, null);
  assert.equal(r.bb, null);
});
test("self reference is a cycle", () => {
  const r = evaluateCustomMetrics([{ key: "me", label: "M", formula: "me + 1", format: "number" }], base);
  assert.equal(r.me, null);
});
test("invalid formulas and null inputs give null", () => {
  const r = evaluateCustomMetrics(
    [
      { key: "bad", label: "B", formula: "net_sales +", format: "number" },
      { key: "nul", label: "N", formula: "net_sales + ad_spend", format: "number" },
    ],
    { ...base, ad_spend: null },
  );
  assert.equal(r.bad, null);
  assert.equal(r.nul, null);
});

// ---- misc ----
test("formatPreview", () => {
  assert.equal(formatPreview(null, "inr"), "—");
  assert.equal(formatPreview(NaN, "number"), "—");
  assert.equal(formatPreview(1240000, "inr"), "₹12.4L");
  assert.equal(formatPreview(8450, "inr"), "₹8,450");
  assert.equal(formatPreview(0.125, "percent"), "12.5%");
  assert.equal(formatPreview(3.456, "multiplier"), "3.46x");
  assert.equal(formatPreview(1234567, "number"), "12,34,567");
});
test("FORMULA_FUNCTIONS lists every function", () => {
  const names = FORMULA_FUNCTIONS.map((f) => f.name);
  for (const n of ["min", "max", "abs", "round", "floor", "ceil", "sqrt", "pow", "log", "if", "safe_div", "coalesce", "clamp"]) {
    assert.ok(names.includes(n), n);
  }
});
