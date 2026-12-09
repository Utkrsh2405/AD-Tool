import test from "node:test";
import assert from "node:assert/strict";
import { accountKey, generateProductInsightRows, profileOfRank, type AccountDaily } from "./generators-product";
import { dayList } from "./generators-core";

const TODAY = "2026-12-05";
const products = Array.from({ length: 120 }, (_, rank) => ({ id: `p${rank}`, rank, price: 500 + (rank % 9) * 400 }));
function account(spend: number, roas: number): AccountDaily {
  const m: AccountDaily = new Map();
  dayList(TODAY, 90).forEach((d, i) => {
    for (const pl of ["META", "GOOGLE"] as const) {
      const s = spend * (0.8 + ((i * 7) % 5) / 10);
      m.set(accountKey(pl, d), { spend: s, value: s * roas, purchases: Math.round((s * roas) / 1500) });
    }
  });
  return m;
}

for (const [label, acc] of [["typical", account(30000, 3)], ["low roas", account(20000, 1.2)], ["tiny", account(500, 2)]] as const) {
  test(`product rows never exceed account totals per day+platform (${label})`, () => {
    const rows = generateProductInsightRows("o", products, TODAY, acc);
    assert.ok(rows.length > 0);
    const sums = new Map<string, { s: number; v: number; p: number }>();
    for (const r of rows) {
      const k = accountKey(r.platform as "META" | "GOOGLE", r.day);
      const x = sums.get(k) ?? { s: 0, v: 0, p: 0 };
      x.s += r.spend; x.v += r.purchaseValue ?? 0; x.p += r.purchases ?? 0;
      sums.set(k, x);
    }
    for (const [k, x] of sums) {
      const a = acc.get(k)!;
      assert.ok(x.s <= a.spend * 0.85 + 0.01, `spend ${k}`);
      assert.ok(x.v <= a.value + 0.01, `value ${k}`);
      assert.ok(x.p <= a.purchases, `purchases ${k}`);
    }
  });
}

test("no rows without account data; zero-revenue products keep zero revenue; deterministic", () => {
  assert.equal(generateProductInsightRows("o", products, TODAY, new Map()).length, 0);
  const acc = account(30000, 3);
  const a = generateProductInsightRows("o", products, TODAY, acc);
  assert.deepEqual(a, generateProductInsightRows("o", products, TODAY, acc));
  for (const r of a) if (profileOfRank(Number(r.productId!.slice(1))) === "ZERO_REV") assert.equal(r.purchaseValue, 0);
});
