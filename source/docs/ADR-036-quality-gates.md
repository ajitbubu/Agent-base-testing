# ADR-036: Deterministic quality gates

Status: Accepted

Quality gates are organization or project profiles containing evidence paths, operators, values, and advisory flags. Evaluation persists one result per rule and one outcome: `PASSED`, `WARNED`, or `FAILED`.

Profiles combine functional, contract, security, performance, GraphQL, messaging, and database evidence. Missing required evidence fails. AI recommendations cannot decide a gate.
