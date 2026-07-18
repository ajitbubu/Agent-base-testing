# Deploy config (reference)

Companion to `SKILL.md`. Local dev uses docker compose; production targets are separate.

## Targets

- **Helm chart:** `source/deploy/helm/aqp-control-plane/` — the production control plane. `values.yaml`
  runs `api` at 3 replicas (HPA 3→20), `web` at 3, `admin-api` at 2 (HPA 2→6), `controller` at 2
  (HPA 2→12). Image pinned by signed digest.
- **Compose (multi-region):** `source/docker-compose.multiregion.yml`.
- **Compose (test):** `source/docker-compose.test.yml` — isolated Postgres/Redis on 55433/6380 for
  integration tests.

## Known production risk to check before scaling

The API's periodic timers (`apps/api/src/server.js` — audit verify/seal, retention evaluation) run
on bare `setInterval` with **no leader election and no plane-mode gate**. With `api` at 3+ replicas
(the chart default), every replica runs audit sealing for every org concurrently — concurrent
mutation of the hash-chained audit log. Confirm whether `seal()` is idempotent/transaction-guarded
before a horizontally-scaled deploy. Details: `source/docs/SCHEDULING_DESIGN.md` §7.

## Required config (production)

Secrets that must be real (not the dev placeholders): `DEV_AUTH_SECRET`,
`CONTROLLER_INTERNAL_TOKEN`, `EXECUTION_ENVELOPE_SECRET`, audit/evidence signing keys. Kubernetes
execution requires an immutable, signed worker image digest (`WORKER_IMAGE_DIGEST`).

This file is a pointer, not a full deploy runbook — see `source/docs/DEPLOYMENT_KUBERNETES.md` and
`DEPLOYMENT_DOCKER.md` for the real procedures.
