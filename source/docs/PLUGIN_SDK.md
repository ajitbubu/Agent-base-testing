# Plugin SDK guide

A manifest declares `id`, `version`, immutable `imageDigest`, `signature`, `capabilities`, `hooks`, `configurationSchema`, `requestedPermissions`, `networkPolicy`, `resourceLimits`, secret references, minimum runner version, and scan status.

Hooks cover validation, execution, cancellation, progress, normalization, artifacts, and health. They operate only on the snapshot. Prisma access, platform DB credentials, tenant permissions, arbitrary egress, plaintext secrets, and unbounded resources are forbidden.

Production admission requires approval and supply-chain verification. Revocation is immediate for new jobs.
