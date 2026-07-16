# AI Cost Management

The gateway estimates tokens and cost before invocation and records actual provider-reported usage afterward. Organization, project, and user daily token quotas; organization monthly token quotas; daily/monthly cost ceilings; and warning thresholds are tenant policy. Zero means no numeric ceiling, not permission to bypass routing or privacy controls.

Use `/api/ai/usage` for request-level metadata and `/api/ai/costs` for totals. Cost data is advisory because providers may bill differently. Operators should set conservative limits, prefer smaller evaluated models for classification/summarization, cap output tokens, avoid sending duplicate context, and require explicit policy approval before fallback to a more expensive model.
