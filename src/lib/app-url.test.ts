import { test } from "node:test";
import assert from "node:assert/strict";
import { pickOrigin, normalizeOrigin, redirectUrisFor, isLocalOriginString } from "./app-url";

test("explicit wins and trailing slash/path stripped", () => {
  assert.equal(pickOrigin({ explicit: "https://ads.example.in/", forwardedHost: "x.vercel.app" }), "https://ads.example.in");
  assert.equal(normalizeOrigin("ads.example.in/foo"), "https://ads.example.in");
});
test("request-derived beats vercel; scheme from forwarded proto", () => {
  assert.equal(pickOrigin({ forwardedHost: "app.brand.in", forwardedProto: "https", vercelUrl: "a.vercel.app" }), "https://app.brand.in");
  assert.equal(pickOrigin({ host: "localhost:3000" }), "http://localhost:3000");
  assert.equal(pickOrigin({ host: "app.brand.in" }), "https://app.brand.in");
  assert.equal(pickOrigin({ forwardedHost: "a.in, b.in", forwardedProto: "https, http" }), "https://a.in");
});
test("vercel production vs preview", () => {
  const base = { vercelProdUrl: "brand.in", vercelUrl: "adpilot-abc.vercel.app" };
  assert.equal(pickOrigin({ ...base, vercelEnv: "production" }), "https://brand.in");
  assert.equal(pickOrigin({ ...base, vercelEnv: "preview" }), "https://adpilot-abc.vercel.app");
  assert.equal(pickOrigin({ vercelEnv: "production", vercelUrl: "only.vercel.app" }), "https://only.vercel.app");
});
test("fallback localhost", () => {
  assert.equal(pickOrigin({}), "http://localhost:3000");
  assert.equal(isLocalOriginString("http://localhost:3000"), true);
  assert.equal(isLocalOriginString("https://brand.in"), false);
});
test("redirect uris follow origin", () => {
  const r = redirectUrisFor("https://brand.in/");
  assert.equal(r.googleSignIn, "https://brand.in/api/auth/callback/google");
  assert.equal(r.meta, "https://brand.in/api/connect/meta/callback");
  assert.equal(r.shopifyWebhook, "https://brand.in/api/webhooks/shopify");
});
test("stale localhost APP_URL is ignored on a live deployment", () => {
  assert.equal(pickOrigin({ explicit: "http://localhost:3000", forwardedHost: "brand.in", forwardedProto: "https", vercelEnv: "production" }), "https://brand.in");
  assert.equal(pickOrigin({ explicit: "http://localhost:3000", host: "localhost:3000" }), "http://localhost:3000");
});

test("normalizeOrigin rejects hosts with spaces or illegal characters", () => {
  assert.equal(normalizeOrigin("not a url"), null);
  assert.equal(normalizeOrigin("https://a b.com"), null);
  assert.equal(normalizeOrigin("https://ex<ample.com"), null);
  assert.equal(normalizeOrigin("https://app.example.com/"), "https://app.example.com");
  assert.equal(normalizeOrigin("localhost:3000"), "http://localhost:3000");
});
