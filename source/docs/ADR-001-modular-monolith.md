# ADR-001: Start with a modular monolith

## Status

Accepted.

## Context

The product needs clear service boundaries but does not yet have traffic patterns or independent team ownership that justify distributed services.

## Decision

Use a modular control-plane application and a separately deployable worker. Preserve domain boundaries in code and communicate with the worker through an explicit execution contract.

## Consequences

- Faster product iteration
- Lower operational overhead
- Easier transactions and local development
- Future service extraction remains possible
- Execution isolation is preserved from the beginning
