import test from "node:test";
import assert from "node:assert/strict";
import { connectRedirectUri } from "./redirect";

test("start and callback derive the identical redirect URI from the same origin", () => {
  for (const o of ["https://brand.in", "https://brand.in/", "http://localhost:3000", "https://x-git-main.vercel.app"]) {
    const start = connectRedirectUri(o, "meta");
    const callback = connectRedirectUri(o, "meta");
    assert.equal(start, callback);
    assert.ok(!start.includes("//api"));
    assert.ok(start.endsWith("/api/connect/meta/callback"));
  }
});

test("a new domain changes the URI", () => {
  assert.notEqual(connectRedirectUri("https://a.in", "google"), connectRedirectUri("https://b.in", "google"));
});
