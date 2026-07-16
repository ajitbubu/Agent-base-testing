# ADR-012: Per-tenant audit hash chains and sealed batches

Status: Accepted

Canonical event data is SHA-256 hashed with the preceding event hash. A per-tenant PostgreSQL advisory lock prevents concurrent forks. Periodic batches record the event range, count, root digest, key identifier, optional HMAC signature, and archive location. Verification detects modification and missing sealed events. HMAC is the initial signing mechanism; asymmetric KMS signatures and trusted timestamps are recommended for stronger independent verification.
