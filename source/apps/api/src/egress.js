// Egress denylist — the sandbox security floor (BROWSER_ENGINE_PHASE_A, T4 / D4).
//
// A sealed test pod may only reach explicitly allowlisted destinations, but the
// allowlist is CIDR-based and a hostile or misconfigured target can still point a
// hostname at a link-local / metadata / private address. This module is the hard
// denylist that closes the SSRF hole the two CRITICAL security-audit findings named:
//
//   1. the denylist is applied to the DISPATCH-TIME RESOLVED IP, not just the policy
//      CIDRs, so a DNS-rebind to 169.254.169.254 is caught at the moment of use; and
//   2. it covers IPv6 too — loopback, ULA (incl. the AWS IPv6 metadata fd00:ec2::),
//      link-local, and — critically — IPv4-MAPPED / 6to4 / NAT64 addresses, which
//      would otherwise smuggle a denied IPv4 (::ffff:169.254.169.254) past a naive
//      v6-only check.
//
// Pure + injectable (the resolver is a parameter) so the whole boundary is
// unit-testable without a cluster or real DNS.

// ---- IPv4 -------------------------------------------------------------------

function parseIpv4(str) {
  const parts = String(str).split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value * 256) + octet;
  }
  return value >>> 0;
}

// [cidr base, prefix length, reason, allowlistable]. First match wins.
//
// `allowlistable` distinguishes two tiers: a range that is `true` is denied for an
// ARBITRARY/rebound target (the SSRF defense) but MAY be opened by an explicit admin
// allowlist entry — RFC1918/ULA are legitimate internal targets. A range that is
// `false` is NEVER reachable, allowlist or not: loopback, link-local, the cloud
// metadata endpoint, CGNAT, multicast, reserved. This is the line the isolation
// suite depends on (an admin can allowlist 10.20.0.0/16 but never 169.254.0.0/16).
const DENIED_V4 = [
  ["0.0.0.0", 8, "unspecified/this-network", false],
  ["10.0.0.0", 8, "RFC1918 private", true],
  ["100.64.0.0", 10, "CGNAT (RFC6598)", false],
  ["127.0.0.0", 8, "loopback", false],
  ["169.254.0.0", 16, "link-local / cloud metadata", false],
  ["172.16.0.0", 12, "RFC1918 private", true],
  ["192.0.0.0", 24, "IETF protocol assignments", false],
  ["192.168.0.0", 16, "RFC1918 private", true],
  ["198.18.0.0", 15, "benchmarking (RFC2544)", false],
  ["224.0.0.0", 4, "multicast", false],
  ["240.0.0.0", 4, "reserved", false]
];

function v4InCidr(value, baseStr, prefix) {
  const base = parseIpv4(baseStr);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (value & mask) === (base & mask);
}

function classifyV4(value) {
  for (const [base, prefix, reason, allowlistable] of DENIED_V4) {
    if (v4InCidr(value, base, prefix)) return { disallowed: true, reason, allowlistable: Boolean(allowlistable) };
  }
  return { disallowed: false };
}

function v4ToString(value) {
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join(".");
}

// ---- IPv6 -------------------------------------------------------------------

// Expand "::" and any trailing dotted-quad, returning a 128-bit BigInt or null.
function parseIpv6(str) {
  let s = String(str).trim();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  s = s.split("%")[0]; // drop a zone id
  if (!s.includes(":")) return null;

  // A trailing IPv4 (e.g. ::ffff:169.254.169.254) becomes two hextets.
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4(tail);
    if (v4 === null) return null;
    s = s.slice(0, lastColon + 1) + hex4((v4 >>> 16) & 0xffff) + ":" + hex4(v4 & 0xffff);
  }

  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 ? (halves[1] ? halves[1].split(":") : []) : null;

  let groups;
  if (rest === null) {
    groups = head;
  } else {
    const fill = 8 - head.length - rest.length;
    if (fill < 0) return null;
    groups = [...head, ...Array(fill).fill("0"), ...rest];
  }
  if (groups.length !== 8) return null;

  let value = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    value = (value << 16n) | BigInt(parseInt(g, 16));
  }
  return value;
}

function hex4(n) { return n.toString(16); }

const DENIED_V6 = [
  ["::1", 128, "loopback", false],
  ["::", 128, "unspecified", false],
  ["fc00::", 7, "unique local (RFC4193)", true],
  ["fe80::", 10, "link-local", false],
  ["ff00::", 8, "multicast", false]
];

function v6InCidr(value, baseStr, prefix) {
  const base = parseIpv6(baseStr);
  if (base === null) return false;
  const mask = prefix === 0 ? 0n : ((1n << 128n) - 1n) ^ ((1n << BigInt(128 - prefix)) - 1n);
  return (value & mask) === (base & mask);
}

// Translation prefixes that embed an IPv4 in their low 32 bits. If an address sits
// in one of these, we classify the EMBEDDED IPv4 — otherwise ::ffff:169.254.169.254
// would look like a harmless v6 address and slip past the v4 denylist.
const V4_MAPPED_PREFIXES = [
  ["::ffff:0:0", 96],   // IPv4-mapped
  ["::", 96],           // deprecated IPv4-compatible
  ["64:ff9b::", 96]     // NAT64 well-known prefix
];

function embeddedV4(value) {
  for (const [base, prefix] of V4_MAPPED_PREFIXES) {
    if (v6InCidr(value, base, prefix)) return Number(value & 0xffffffffn) >>> 0;
  }
  // 6to4: 2002:AABB:CCDD::/48 embeds A.B.C.D in bits 16..48.
  if (v6InCidr(value, "2002::", 16)) return Number((value >> 80n) & 0xffffffffn) >>> 0;
  return null;
}

function classifyV6(value) {
  const embedded = embeddedV4(value);
  if (embedded !== null) {
    const verdict = classifyV4(embedded);
    if (verdict.disallowed) return { disallowed: true, reason: `${verdict.reason} (embedded IPv4 ${v4ToString(embedded)})`, allowlistable: verdict.allowlistable };
  }
  for (const [base, prefix, reason, allowlistable] of DENIED_V6) {
    if (v6InCidr(value, base, prefix)) return { disallowed: true, reason, allowlistable: Boolean(allowlistable) };
  }
  return { disallowed: false };
}

// ---- public API -------------------------------------------------------------

// Classify a single IP literal. Returns { ip, family, disallowed, reason? }.
// A string that is not a parseable IP is treated as disallowed (fail closed).
export function classifyEgressAddress(address) {
  const raw = String(address).trim();
  const v4 = parseIpv4(raw);
  if (v4 !== null) return { ip: v4ToString(v4), family: 4, ...classifyV4(v4) };
  const v6 = parseIpv6(raw);
  if (v6 !== null) return { ip: raw.toLowerCase(), family: 6, ...classifyV6(v6) };
  return { ip: raw, family: null, disallowed: true, reason: "not a valid IP address" };
}

export function isDisallowedEgressTarget(address) {
  return classifyEgressAddress(address).disallowed;
}

// Config-time check for an admin-supplied allowlist entry: reject only ranges that
// must NEVER be reachable (metadata/link-local/loopback/CGNAT/multicast). Deliberate
// private-range (RFC1918/ULA) allowlisting for an internal target is permitted.
export function isNeverAllowlistable(address) {
  const verdict = classifyEgressAddress(address);
  return verdict.disallowed && !verdict.allowlistable;
}

// Throw AppError-shaped on a denied address. Kept dependency-free so the module
// stays pure; callers map the code to their HTTP layer.
export function assertEgressTargetAllowed(address) {
  const verdict = classifyEgressAddress(address);
  if (verdict.disallowed) {
    const error = new Error(`Egress target ${verdict.ip} is disallowed: ${verdict.reason}`);
    error.status = 403;
    error.code = "EGRESS_TARGET_DISALLOWED";
    throw error;
  }
  return verdict;
}

// Resolve a hostname (or accept an IP literal) at DISPATCH time and assert every
// resolved address is allowed — the DNS-rebinding defense. `lookup` matches the
// shape of dns.promises.lookup(host, { all: true }); inject a fake in tests.
export async function resolveEgressTarget(hostOrUrl, { lookup } = {}) {
  let host = String(hostOrUrl).trim();
  try { host = new URL(host).hostname; } catch { /* not a URL — treat as a bare host/IP */ }
  host = host.replace(/^\[|\]$/g, "");

  // An IP literal skips DNS entirely (and can't be rebound).
  const literal = classifyEgressAddress(host);
  if (literal.family) { assertEgressTargetAllowed(host); return [literal.ip]; }

  if (typeof lookup !== "function") {
    const { promises } = await import("node:dns");
    lookup = (h, opts) => promises.lookup(h, opts);
  }
  const records = await lookup(host, { all: true });
  const addresses = (Array.isArray(records) ? records : [records]).map((r) => (typeof r === "string" ? r : r.address));
  if (!addresses.length) { const e = new Error(`Egress target ${host} did not resolve`); e.status = 403; e.code = "EGRESS_TARGET_UNRESOLVED"; throw e; }
  for (const address of addresses) assertEgressTargetAllowed(address);
  return addresses;
}

// The denied ranges as CIDR strings, for use as NetworkPolicy ipBlock `except`
// entries (belt-and-suspenders alongside the resolve-time check).
export const DENIED_EGRESS_CIDRS_V4 = Object.freeze(DENIED_V4.map(([base, prefix]) => `${base}/${prefix}`));
