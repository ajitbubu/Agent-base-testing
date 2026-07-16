# Model Routing Policy

Routing is deny by default. The gateway first resolves the project policy, otherwise the organization policy. A route is eligible only when its provider and model are enabled and allowlisted; the model advertises the requested capability; region and data classification are allowed; private-model requirements hold; health/circuit state is acceptable; evaluation is passing; prompt/output limits fit; and token/cost quotas remain. Local, private, and mock routes do not become external merely because an endpoint is configured.

Project policy must be a subset of organization provider/model/region/classification permissions and cannot relax external-AI, private-model, token, or cost limits. RBAC is evaluated separately; policy never grants a user permission.

Fallback is disabled unless explicitly allowed. Each fallback is reevaluated against every constraint. A rate limit, timeout, provider failure, open circuit, missing credential reference, or unavailable approved route never permits an unapproved model. The final outcome is fail closed.
