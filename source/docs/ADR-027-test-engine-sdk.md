# ADR-027: Versioned test-engine SDK

Status: Accepted

All execution types implement the `TestEngine` contract exported with the versioned test schema. It declares identity, version, capabilities, protocols, assertions, configuration schema, resources, compatible schema versions, validation, execution, cancellation, progress, normalization, artifacts, and health.

The worker resolves an engine from a registry and always returns `aqp-result/v1`. Engines do not read the control-plane database. The controller remains responsible for leasing, tenant ownership, persistence, cancellation, timeouts, artifacts, audit, and evidence.
