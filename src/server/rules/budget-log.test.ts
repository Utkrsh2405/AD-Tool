import test from "node:test";
import assert from "node:assert/strict";
import { decideBudget, parseScope } from "./conditions";
import { budgetPresets } from "./templates";
import { buildRunLogCsv, csvCell, istStamp, RUN_LOG_HEADER } from "./run-log";
import { handleFromUrl, mergeDays } from "./creative-rules";
import { parseCatalogueConditions } from "./catalogue-eval";

test("budget presets: spec thresholds, approval on, inside the 50% guard", () => {
  const [up, down] = budgetPresets();
  assert.deepEqual(up!.draft.conditions, [{ metric: "roas", op: ">", value: 1.8, window: "3d" }]);
  assert.equal(up!.draft.actionType, "BUDGET_INCREASE_PCT");
  assert.equal(up!.draft.actionValue, 20);
  assert.ok((up!.draft.maxBudgetCap ?? 0) > 0);
  assert.deepEqual(down!.draft.conditions, [{ metric: "roas", op: "<", value: 1, window: "3d" }]);
  assert.equal(down!.draft.actionType, "BUDGET_DECREASE_PCT");
  assert.equal(down!.draft.actionValue, 10);
  assert.ok((down!.draft.scope.minBudget ?? 0) > 0);
  assert.equal(up!.draft.requireApproval && down!.draft.requireApproval, true);
});

test("increase preset: capped by the rule ceiling and the account cap", () => {
  const d = decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 20, current: 9000, maxBudgetCap: 10000, hardCap: 100000 });
  assert.deepEqual(d, { ok: true, newBudget: 10000, clamped: true });
  const e = decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 20, current: 9000, maxBudgetCap: 50000, hardCap: 9500 });
  assert.deepEqual(e, { ok: true, newBudget: 9500, clamped: true });
  assert.equal(decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 20, current: 10000, maxBudgetCap: 10000 }).ok, false);
});

test("decrease preset: floor is respected and never raises the budget", () => {
  assert.deepEqual(decideBudget({ actionType: "BUDGET_DECREASE_PCT", actionValue: 10, current: 1000, minBudget: 500 }), { ok: true, newBudget: 900, clamped: false });
  assert.deepEqual(decideBudget({ actionType: "BUDGET_DECREASE_PCT", actionValue: 10, current: 520, minBudget: 500 }), { ok: true, newBudget: 500, clamped: true });
  const atFloor = decideBudget({ actionType: "BUDGET_DECREASE_PCT", actionValue: 10, current: 500, minBudget: 500 });
  assert.equal(atFloor.ok, false);
  const below = decideBudget({ actionType: "BUDGET_DECREASE_PCT", actionValue: 10, current: 400, minBudget: 500 }); // already under the floor: do nothing
  assert.equal(below.ok, false);
});

test("50% guard still holds: big raises without a ceiling are refused", () => {
  assert.equal(decideBudget({ actionType: "BUDGET_INCREASE_PCT", actionValue: 60, current: 1000 }).ok, false);
});

test("parseScope keeps a valid floor and drops junk", () => {
  assert.equal(parseScope({ level: "CAMPAIGN", minBudget: 500 }).minBudget, 500);
  assert.equal(parseScope({ minBudget: -3 }).minBudget, undefined);
});

test("run log CSV: header, one row per run, product and trigger values, estimate labelled", () => {
  const csv = buildRunLogCsv([{
    createdAt: new Date("2026-12-07T06:00:00Z"), ruleName: "No-sales products", entityType: "product", entityName: "Blue, Kurta", entityExtId: "p1", status: "APPLIED",
    message: "Excluded from ads.", approvedById: "u1", appliedAt: new Date("2026-12-07T06:01:00Z"),
    snapshot: { productAction: "EXCLUDE", estSavedSpend: 2100, conditions: [{ text: "Ad spend in the last 7 days is more than 1000", actual: 2100 }] },
  }]);
  const lines = csv.replace("﻿", "").trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[0], RUN_LOG_HEADER.map(csvCell).join(","));
  assert.match(lines[0]!, /Estimated spend saved \(INR, estimate\)/);
  assert.match(lines[1]!, /"Blue, Kurta"/);
  assert.match(lines[1]!, /Exclude from ads/);
  assert.match(lines[1]!, /2026-12-07 11:30/); // IST
  assert.match(lines[1]!, /actual 2100/);
  assert.match(lines[1]!, /,2100,/);
});

test("CSV cells are escaped and spreadsheet formulas neutralised", () => {
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("@cmd"), "'@cmd");
  assert.equal(csvCell(null), "");
  assert.equal(istStamp(new Date("2026-12-07T20:00:00Z")), "2026-12-08 01:30");
});

test("creative helpers: product handle from landing URL, merged series for shared creatives", () => {
  assert.equal(handleFromUrl("https://shop.in/products/Blue-Kurta?utm_source=meta"), "blue-kurta");
  assert.equal(handleFromUrl("https://shop.in/collections/all"), null);
  assert.equal(handleFromUrl(null), null);
  const m = mergeDays([
    [{ date: "2026-12-06", spend: 100, impressions: 1000, clicks: 10, purchases: 1, purchaseValue: 500, frequency: 2 }],
    [{ date: "2026-12-06", spend: 50, impressions: 1000, clicks: 5, purchases: 0, purchaseValue: 0, frequency: 4 }],
  ]);
  assert.equal(m.length, 1);
  assert.equal(m[0]!.spend, 150);
  assert.equal(m[0]!.frequency, 3);
});

test("ad / creative conditions: out-of-stock pause uses linkedStock, point-in-time", () => {
  const c = parseCatalogueConditions("AD", [{ metric: "linkedStock", op: "eq", value: 0, windowDays: 7 }, { metric: "ageDays", op: "gt", value: 1 }]);
  assert.equal(c.length, 1); // ageDays is a creative metric, not an ad metric
  assert.equal(c[0]!.windowDays, undefined);
});
