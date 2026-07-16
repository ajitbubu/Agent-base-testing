# AI Operations Runbook

## Readiness

- PostgreSQL is reachable and migration `20260718000000_ai_quality_intelligence` is applied.
- The execution controller is live; queued generation is durable even while it is unavailable.
- At least one provider/model route is enabled, healthy, evaluated, and approved by the effective tenant policy.
- External routes require an approved region, classification, private-model decision, and a credential reference. Never place a credential in provider JSON or environment committed to source control.

## Provider outage

Inspect `/api/ai/providers/{id}/health`, `/api/ai/metrics`, request error codes, and circuit state. After three terminal failures the gateway opens the provider circuit. Fallback occurs only when the tenant policy allows it and the fallback independently satisfies provider, model, region, classification, privacy, and health constraints. Otherwise requests fail closed. Do not bypass the gateway.

## Queue recovery

Generation jobs remain in PostgreSQL. Restart the execution controller; it processes `QUEUED` rows oldest first. `RUNNING` jobs require operator reconciliation in this initial release: confirm that no provider call remains active, then return the job to `QUEUED` or mark it `FAILED` with an audit record. Never delete a candidate to hide a failed evaluation.

## Incident containment

Disable the affected provider and policy, revoke its secret reference, preserve AI request/usage/audit metadata, run the safety evaluation dataset, and review retained content according to tenant policy. Prompt and response bodies default to no retention. See `AI_INCIDENT_RESPONSE.md`.

## Alerts

Alert on provider failures, circuit openings, blocked requests, redactions, validation failures, quota/cost thresholds, latency, token volume, fallback use, low evaluation pass rate, and growing queued-generation depth. Metrics contain identifiers and counts only, never prompts, tokens, credentials, or response bodies.
