# ADR-028: Engine registry and supply-chain approval

Status: Accepted

Engine versions are immutable registry entries. Production admission requires a sha256 image digest, signature metadata, passed vulnerability scan, security approval, compatible runner version, and explicit tenant allowlist. Tags are never execution identities.

Revocation disables new scheduling. Evidence retains the selected digest and version. Local seed attestations are development-only and not production trust material.
