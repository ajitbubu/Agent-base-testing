# ADR-013: Evidence bundle format

Status: Accepted

Evidence uses a versioned canonical JSON manifest, individually hashed masked artifacts, a bundle digest, and an optional signature. JSON is portable, deterministic, and easy to verify without platform code. Large binary artifacts will be referenced by immutable object URI rather than embedded. An archive container and asymmetric signature profile can be added without changing the v1 artifact semantics.
