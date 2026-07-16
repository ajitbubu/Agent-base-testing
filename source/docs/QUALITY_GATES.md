# Quality gates and release profiles

Rules use `{ key, path, operator, value, advisory }`; operators are `gte`, `lte`, and `equals`. Required failures produce `FAILED`, advisory failures `WARNED`, otherwise `PASSED`.

Pull-request profiles should require functional/contract evidence and no new critical findings. Pre-release adds provider verification, high security thresholds, performance regression, and GraphQL compatibility. Production promotion adds approved baselines, remediation or explicit acceptance, and messaging/database workflow evidence.

Service accounts may evaluate approved profiles but cannot manage them. AI recommendations never decide gates.
