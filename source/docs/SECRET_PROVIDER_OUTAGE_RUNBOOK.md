# Secret-provider outage runbook

1. Confirm failures using provider health, `secret-resolution failures`, and execution retry metrics. Never paste a token or resolved value into a ticket.
2. Pause affected execution pools or projects. Do not bypass the provider by copying values into PostgreSQL, queue payloads, environment metadata, or Kubernetes Job specifications.
3. Verify workload identity, provider endpoint/DNS, regional status, rate limits, reference state, and provider audit request IDs.
4. For a regional provider incident, use an approved provider-native replica and update non-secret provider metadata under change control. Record an audit event.
5. Resume a small canary pool, verify access events and masking, then restore capacity.
6. Rotate any credential suspected of exposure and verify no sensitive value entered logs, traces, evidence, or support bundles.

Escalate immediately if masking failed, a value was persisted, access originated outside an execution context, or provider audit records disagree with platform access events.
