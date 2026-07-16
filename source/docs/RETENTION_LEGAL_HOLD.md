# Retention and legal-hold guide

Legal holds are organization-admin operations. Define the narrowest project, resource type, and resource identifiers practical, record a non-sensitive reason, and review active holds periodically. A matching active hold always prevents deletion.

Policy precedence is legal hold, resource assignment, project policy, organization policy, then retain-by-default. `POST /api/retention/evaluate` creates durable jobs but does not override holds. Failed deletion moves to retrying. Successful deletion creates a hashed certificate. Releasing a hold is audited and permits the next evaluation to apply normal policy.

Do not use retention to delete audit records automatically. Configure storage-provider lifecycle rules for object artifacts and retain their versioned policy evidence. Cryptographic erasure requires deletion of a dedicated data-encryption key; shared keys do not provide resource-level erasure.
