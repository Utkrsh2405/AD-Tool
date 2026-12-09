import { test } from "node:test";
import assert from "node:assert/strict";
import { isBlockedIp, isBlockedHostname } from "./net-guard";

test("blocks private/loopback/link-local IPv4", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1"])
    assert.equal(isBlockedIp(ip), true, ip);
});
test("allows public IPv4", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "172.15.0.1", "100.63.0.1"]) assert.equal(isBlockedIp(ip), false, ip);
});
test("blocks IPv6 loopback, ULA, link-local, mapped private", () => {
  for (const ip of ["::1", "::", "fc00::1", "fd12::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "[::1]", "ff02::1"])
    assert.equal(isBlockedIp(ip), true, ip);
});
test("allows public IPv6 and mapped public", () => {
  assert.equal(isBlockedIp("2606:4700:4700::1111"), false);
  assert.equal(isBlockedIp("::ffff:8.8.8.8"), false);
});
test("invalid IP refused", () => assert.equal(isBlockedIp("not-an-ip"), true));
test("hostnames", () => {
  assert.equal(isBlockedHostname("localhost"), true);
  assert.equal(isBlockedHostname("api.localhost"), true);
  assert.equal(isBlockedHostname("db.internal"), true);
  assert.equal(isBlockedHostname("127.0.0.1"), true);
  assert.equal(isBlockedHostname("script.google.com"), false);
});
