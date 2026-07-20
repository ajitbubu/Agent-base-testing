import test from "node:test";
import assert from "node:assert/strict";
import { classifyEgressAddress, isDisallowedEgressTarget, assertEgressTargetAllowed, resolveEgressTarget } from "../src/egress.js";
import { validateEgressPolicy } from "../src/execution-providers.js";

// T4 — sandbox egress denylist (BROWSER_ENGINE_PHASE_A / D4). These are the SSRF
// boundary; the [CRITICAL] cases are the two the security audit flagged.

test("[CRITICAL] cloud metadata + private/link-local IPv4 are denied", () => {
  for (const ip of ["169.254.169.254", "169.254.0.1", "10.0.0.5", "172.16.9.9", "192.168.1.1", "127.0.0.1", "0.0.0.0", "100.64.0.1", "192.0.0.1"]) {
    assert.equal(isDisallowedEgressTarget(ip), true, `${ip} must be denied`);
  }
});

test("ordinary public IPv4 is allowed", () => {
  for (const ip of ["1.1.1.1", "8.8.8.8", "93.184.216.34", "203.0.113.10"]) {
    assert.equal(isDisallowedEgressTarget(ip), false, `${ip} must be allowed`);
  }
});

test("[CRITICAL] an IPv4-mapped IPv6 metadata address cannot smuggle past a v6 check", () => {
  // ::ffff:169.254.169.254 embeds the metadata IPv4 — must be unwrapped + denied.
  const v = classifyEgressAddress("::ffff:169.254.169.254");
  assert.equal(v.disallowed, true);
  assert.match(v.reason, /embedded IPv4 169\.254\.169\.254/);
  // NAT64 + 6to4 forms of the same address are denied too.
  assert.equal(isDisallowedEgressTarget("64:ff9b::a9fe:a9fe"), true); // 169.254.169.254
  assert.equal(isDisallowedEgressTarget("2002:a9fe:a9fe::"), true);   // 6to4 of 169.254.169.254
});

test("IPv6 loopback / ULA (incl. AWS metadata) / link-local are denied; public v6 allowed", () => {
  for (const ip of ["::1", "fc00::1", "fd00:ec2::254", "fe80::1", "ff02::1"]) {
    assert.equal(isDisallowedEgressTarget(ip), true, `${ip} must be denied`);
  }
  assert.equal(isDisallowedEgressTarget("2606:4700:4700::1111"), false); // public (Cloudflare)
});

test("a mapped PUBLIC IPv4 stays allowed (no over-blocking)", () => {
  assert.equal(isDisallowedEgressTarget("::ffff:8.8.8.8"), false);
});

test("garbage / non-IP fails closed (denied)", () => {
  for (const bad of ["not-an-ip", "", "999.1.1.1", "10.0.0"]) {
    assert.equal(isDisallowedEgressTarget(bad), true, `${bad} must fail closed`);
  }
});

test("assertEgressTargetAllowed throws a 403 EGRESS_TARGET_DISALLOWED on a denied IP", () => {
  try { assertEgressTargetAllowed("169.254.169.254"); assert.fail("should have thrown"); }
  catch (e) { assert.equal(e.status, 403); assert.equal(e.code, "EGRESS_TARGET_DISALLOWED"); }
});

// ---- resolve-time (DNS rebinding) -------------------------------------------

test("[CRITICAL] resolveEgressTarget rejects a hostname that resolves to metadata", async () => {
  const lookup = async () => [{ address: "169.254.169.254", family: 4 }];
  await assert.rejects(() => resolveEgressTarget("http://evil.example.com/path", { lookup }), /disallowed/);
});

test("resolveEgressTarget rejects if ANY resolved address is denied (mixed record set)", async () => {
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.5", family: 4 }];
  await assert.rejects(() => resolveEgressTarget("api.example.com", { lookup }), /10\.0\.0\.5 is disallowed/);
});

test("resolveEgressTarget allows a host that resolves only to public IPs, returns them", async () => {
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }, { address: "2606:4700::1", family: 6 }];
  const addrs = await resolveEgressTarget("https://good.example.com", { lookup });
  assert.deepEqual(addrs, ["93.184.216.34", "2606:4700::1"]);
});

test("resolveEgressTarget checks an IP literal directly without DNS", async () => {
  let called = false;
  const lookup = async () => { called = true; return []; };
  await assert.rejects(() => resolveEgressTarget("169.254.169.254", { lookup }), /disallowed/);
  assert.equal(called, false); // literal is checked without resolving
});

// ---- config-time (validateEgressPolicy integration) -------------------------

test("validateEgressPolicy rejects an allowlist entry that opens a NEVER-allowlistable range", () => {
  assert.throws(() => validateEgressPolicy({ egressAllowlist: [{ cidr: "169.254.0.0/16" }] }), /disallowed range/); // metadata/link-local
  assert.throws(() => validateEgressPolicy({ egressAllowlist: [{ cidr: "127.0.0.0/8" }] }), /disallowed range/);    // loopback
  assert.throws(() => validateEgressPolicy({ egressAllowlist: [{ cidr: "100.64.0.0/10" }] }), /disallowed range/);  // CGNAT
});

test("validateEgressPolicy accepts a legitimate public entry AND a deliberate private (RFC1918) internal target", () => {
  assert.equal(validateEgressPolicy({ egressAllowlist: [{ cidr: "93.184.216.0/24" }] }).egressAllowlist.length, 1);
  // An admin may open an internal VPC range on purpose — this must NOT be rejected.
  assert.equal(validateEgressPolicy({ egressAllowlist: [{ cidr: "10.20.0.0/16" }] }).egressAllowlist.length, 1);
});
