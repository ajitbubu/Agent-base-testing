# Customer runner threat model

- Stolen registration tokens are short-lived, single-use, hashed, capability/scope bounded, and auditable.
- Persistent credentials are high entropy, hashed centrally, encrypted locally, expiring, rotatable, and revocable.
- No inbound listener or firewall opening is required; all control traffic is outbound TLS.
- Signed envelopes prevent job tampering. Tenant, project, pool, capability, concurrency, version, and target scopes are checked before assignment and locally before execution.
- Secret references resolve only from runner-local environment or future Vault/cloud providers. Values are held in memory, redacted from results, never placed in queues, database snapshots, pod specifications, or structured logs, and references are cleared after execution.
- Air-gapped mode requires locally mirrored signed images and reachable private control/artifact endpoints.
- Residual risks: HMAC distribution, compromised runner host, JavaScript memory copies, target-response secret leakage, and missing hardware-backed identity. Mitigate with mTLS/workload identity, dedicated hosts, egress enforcement, short credential lifetime, and artifact scanning.
