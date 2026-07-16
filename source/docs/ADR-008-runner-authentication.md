# ADR-008: Customer runner authentication

Status: Accepted

Administrators issue single-use registration credentials valid for at most one hour. Registration atomically consumes the token and returns a high-entropy persistent credential stored only as a SHA-256 hash by the control plane. Runner configuration is encrypted locally with AES-256-GCM. Credentials expire, rotate by revoking predecessors, and are centrally revocable. Runners initiate every TLS connection and receive only jobs matching their organization, optional project, pool, capability, scope, version, and concurrency policy.

Execution envelopes use HMAC-SHA256 for the initial release. Production must provision the verification secret through workload secret delivery; asymmetric signing and mTLS workload identity are preferred follow-up controls.
