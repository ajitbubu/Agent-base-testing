# SLO, Capacity, Observability, and Cost Operations

Initial objectives are configurable in `service_slos`: control-plane availability 99.9%, API P95 latency below 500 ms, execution-submission durability 99.99%, and separate objectives for results, artifacts, audit, runner connectivity, AI, and notifications. Measurements store good/total events by region. Error budgets calculate consumption and burn rate; high burn freezes releases, while warning burn restricts rollout.

Golden signals are emitted by service and region: request rate, latency, errors, saturation, queue depth/age, worker capacity, replication lag, object failures, AI provider health, notification delivery, and dependency state. Synthetic probes test login, project read, durable submission, event reconnect, artifact query, and admin health without using customer data.

Capacity forecasts cover APIs, users, jobs, Kubernetes quotas, workers, security scans, performance virtual-user minutes, AI tokens, object/audit storage, PostgreSQL, Redis, search, and time-series stores. Autoscalers have explicit minimums, maximums, stabilization windows, and resource/backlog targets. Human review is required before raising upper bounds.

Cost records are attributable by tenant, run, engine, and region for compute, storage, transfer, security scans, performance load, AI, runners, and notifications. Alert on budget thresholds, abrupt unit-cost changes, and sustained margin anomalies. Cost estimates never alter authorization; entitlements and explicit suspension state do.
