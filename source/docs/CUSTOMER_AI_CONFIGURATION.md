# Customer AI Configuration

1. Register the provider credential in the existing secret manager and obtain its `secret://organization/...` reference.
2. Create an organization provider configuration containing provider type, endpoint, region, credential reference, disabled state, and non-secret options. Requests containing `apiKey`, `credential`, or `secret` values are rejected.
3. Register or enable evaluated model metadata and capabilities.
4. Create an organization policy with external AI disabled. Add approved providers/models, regions, classifications, quotas, cost ceilings, retention, and private-model rules.
5. Run provider health and evaluation checks. Enable the provider and, only after governance approval, external AI.
6. Add narrower project policies when needed; a project policy overrides the organization policy but cannot grant RBAC permission.

For private/local deployments use an OpenAI-compatible endpoint reachable only from the control plane. TLS validation, network policy, workload identity, provider data-retention settings, and regional processing remain deployment responsibilities. No real identity-provider or AI-provider credentials are included in this repository.
