# ADR-031: Performance summaries in PostgreSQL

Status: Accepted

PostgreSQL stores run identity, thresholds, baselines, comparisons, and compact percentile summaries. High-cardinality raw samples go to an external metrics artifact and are represented by URI plus integrity metadata.

Virtual users, duration, request count, target, environment, and timeouts are capped before execution. Production load is disabled unless policy enables it. Baseline promotion is explicit.
