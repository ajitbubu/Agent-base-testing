# Cost Attribution and Capacity Operations

Cost inputs are immutable and idempotent. Each record identifies category, provider, quantity, unit, currency, time, and optional tenant, project, run, region, and engine. Aggregation groups by tenant, region, engine, or category and records source count and checksum, optional revenue and margin estimate, budget status, and anomaly status. Cost never grants authorization or silently suspends a tenant.

Capacity forecasts require current use, current capacity, daily growth, horizon, and maximum utilization. The stored upper bound and recommendation make planning assumptions reviewable. Kubernetes upper bounds remain explicit: API and web scale on compute plus request signals; the controller scales on backlog, oldest-job age, concurrency, and CPU; isolated worker and performance workloads remain bounded Jobs and quotas. Raising a maximum requires an owner, load evidence, cost review, and rollback threshold.
