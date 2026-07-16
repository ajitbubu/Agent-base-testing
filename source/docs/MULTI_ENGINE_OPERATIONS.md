# Multi-engine operations

## Preflight

1. Apply migrations and seed local built-ins.
2. Confirm Redis, controller, and a compatible worker are ready.
3. Verify digest, approval, scan, runner compatibility, and tenant/project allowlist.
4. Confirm target authorization, egress policy, references, quota, and pool.

## Failure triage

- `ENGINE_UNAVAILABLE`: approve a signed digest with a passed scan.
- `ENGINE_NOT_ALLOWED`: update reviewed tenant/project policy; never bypass it.
- `PRODUCTION_SCAN_DISABLED`: add a reviewed production policy and authorized window.
- no compatible worker: inspect capabilities and heartbeat expiry.
- database rejection: use a parameterized SELECT template.
- messaging timeout: inspect reachability and bounded filters without logging credentials.

Revocation prevents new scheduling. Cancel active work through the run endpoint. Snapshots and evidence remain queryable.
