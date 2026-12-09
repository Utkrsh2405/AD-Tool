import test from "node:test";
import assert from "node:assert/strict";
import { buildUploadRequests } from "./hash";
import { parseDraftSpec } from "@/lib/campaigns/spec";
import { buildDraftSpec, emptyBuilderForm } from "@/components/meta-studio/build-spec";

const batch = { schema: ["EMAIL_SHA256"] as never, data: [["a"], ["b"], ["c"]], rowsInvalid: 0 } as never;

test("batch_seq continues across chunks and last flag only on the final chunk", () => {
  const first = buildUploadRequests(batch, 1, 10_000, { startSeq: 1, last: false });
  assert.equal(first[0].session.batch_seq, 1);
  assert.equal(first[0].session.last_batch_flag, false);
  const second = buildUploadRequests(batch, 1, 10_000, { startSeq: 2, last: true });
  assert.equal(second[0].session.batch_seq, 2);
  assert.equal(second[0].session.last_batch_flag, true);
});

test("advanced Meta settings survive parseDraftSpec", () => {
  const spec = buildDraftSpec({ ...emptyBuilderForm("px", "pg"), name: "t" }, "acct", { live: false });
  assert.ok(spec.meta?.advanced);
  const r = parseDraftSpec(spec);
  if (r.ok) assert.deepEqual(r.spec.meta?.advanced, spec.meta?.advanced);
  else assert.ok(!r.errors.some((e) => e.path.includes("advanced")));
});
