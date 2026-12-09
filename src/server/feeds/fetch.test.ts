import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFeedUrl, safeFetchFeed } from "./fetch";

test("checkFeedUrl rejects bad schemes, credentials, ports, private hosts", () => {
  for (const u of ["ftp://a.com/x", "file:///etc/passwd", "https://user:pw@a.com/", "https://a.com:8443/x", "http://localhost/x", "http://127.0.0.1/x", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://10.0.0.5/", "not a url", "http://foo.internal/"]) {
    assert.equal(checkFeedUrl(u).ok, false, u);
  }
  assert.equal(checkFeedUrl("https://example.com/feed.csv").ok, true);
});

test("safeFetchFeed blocks private targets without connecting", async () => {
  for (const u of ["http://127.0.0.1/feed.csv", "http://192.168.1.1/", "http://169.254.169.254/", "http://[::ffff:127.0.0.1]/", "http://0.0.0.0/"]) {
    const r = await safeFetchFeed(u);
    assert.equal(r.ok, false, u);
  }
});
