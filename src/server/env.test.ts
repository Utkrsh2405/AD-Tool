import { test } from "node:test";
import assert from "node:assert/strict";
import { env, resetEnvCache } from "./env";

test("production derives the PII salt from AUTH_SECRET, but still rejects a short one", () => {
  Object.assign(process.env, { NODE_ENV: "production", DATABASE_URL: "postgres://x", AUTH_SECRET: "a-test-secret-a-test-secret" });
  delete process.env.PII_HASH_SALT;
  resetEnvCache();
  const salt = env().PII_HASH_SALT!;
  assert.equal(salt.length, 64);
  resetEnvCache();
  assert.equal(env().PII_HASH_SALT, salt);

  process.env.PII_HASH_SALT = "short";
  resetEnvCache();
  assert.throws(() => env(), /PII_HASH_SALT/);
});
