import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultLayout, moveItem, normalizeLayout, widgetIds } from "@/lib/dashboard-layout";

test("normalizeLayout keeps saved order and appends new widgets", () => {
  const layout = normalizeLayout({ widgets: [
    { id: "integrations", size: "half", hidden: true },
    { id: "unknown", size: "full", hidden: false },
    { id: "integrations", size: "full", hidden: false },
  ] });
  assert.equal(layout[0].id, "integrations");
  assert.equal(layout[0].hidden, true);
  assert.equal(layout.length, widgetIds.length);
});

test("normalizeLayout falls back to the default layout for invalid data", () => {
  assert.deepEqual(normalizeLayout("nope"), defaultLayout());
});

test("moveItem reorders and ignores out-of-range moves", () => {
  assert.deepEqual(moveItem(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(moveItem(["a", "b"], 0, 5), ["a", "b"]);
});
