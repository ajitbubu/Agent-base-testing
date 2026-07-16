# Audit-integrity incident runbook

1. Treat `FAILED` verification as a security incident. Stop batch sealing and preserve database, object archive, signing-key logs, and replicas.
2. Record the failing event/range and whether the cause is a content hash, preceding link, sealed count, root digest, or signature.
3. Compare the sealed manifest with the object-lock archive and an independently retained digest. Do not rewrite or “repair” the primary chain.
4. Restrict database administration, rotate the audit signing key if compromise is plausible, and investigate privileged actions.
5. Recover into a separate forensic environment. Resume production with a documented chain discontinuity and new signed genesis marker only after security approval.

Hash chaining is tamper evidence, not absolute immutability. A database administrator with signing-key access can forge history; separate KMS authority and WORM archives reduce that risk.
