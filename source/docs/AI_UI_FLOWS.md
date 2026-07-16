# AI UI Flows

## Generate and review

The project AI workspace accepts an OpenAPI operation or natural-language intent, shows durable queued/running/failed/completed progress, then links to validated candidates. Review presents the immutable source snapshot beside the current candidate, rationale, confidence, risk indicators, version comparison, comments, rejection reason, and approval history. Edit creates a revision. Approve does not publish. Publish requires its own permission and never executes. Rollback restores a prior candidate as a new revision.

## Quality intelligence

Failed-run panels show classification, confidence, evidence references, recommended owner, suggested actions, and root-cause hypotheses explicitly labeled as hypotheses. Coverage dashboards show weighted dimensions, gaps, configuration, and the advisory disclaimer. Schema-impact and maintenance panels separate deterministic diff/evidence from recommendations.

## Administration

Organization administrators manage credential-reference-only providers, health, models, policy, quotas, regions, classifications, retention, usage/cost, and evaluations. Project administrators may only narrow organization policy. Auditors see route/usage/audit metadata, not retained prompt/response content unless separately authorized by policy. Empty, denied, unhealthy, quota-exceeded, and external-AI-disabled states explain the policy outcome without exposing foreign resources or secrets.
