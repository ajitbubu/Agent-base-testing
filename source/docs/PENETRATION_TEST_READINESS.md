# Penetration Test Readiness

Independent testing is required before launch. This document defines preparation and does not claim a penetration test was performed.

- Scope separate tenant API, admin API, OIDC callbacks, service/runner tokens, webhooks, SSE, upload/import parsers, AI gateway, customer runner channel, Kubernetes job creation, object links, and operational endpoints.
- Provide two tenants and roles at every privilege level, plus revoked/expired credentials and an isolated synthetic execution target.
- Explicitly authorize only the test environment, dates, source addresses, request-rate ceiling, and safe techniques. Destructive scans, denial of service, real customer data, and third-party targets are prohibited unless separately approved.
- Validate tenant enumeration, IDOR, role escalation, platform-role separation, support and break-glass workflows, webhook replay, SSRF, injection, parser abuse, secret leakage, prompt injection, artifact authorization, region-policy bypass, metering manipulation, and race/idempotency behavior.
- Supply architecture, data flows, OpenAPI, SBOM, image digests, dependency report, threat models, test accounts, logging contacts, stop procedure, and incident escalation.
- Preserve findings in the security system with severity, evidence, affected version, owner, remediation SLA, retest, risk acceptance expiry, and release gate.
- Remove test identities and data, rotate exposed test credentials, verify logs contain no secrets, and publish an internal closure report.
