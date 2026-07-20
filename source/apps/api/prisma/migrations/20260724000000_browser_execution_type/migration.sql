-- Browser engine Phase A, Lane A (T1): BROWSER execution type.
-- Cascades to the ExecutionType[] capability columns on ExecutionPool,
-- WorkerInstance, RunnerCapability and the runner allowlist -- no column
-- change needed, the array element type widens with the enum.
ALTER TYPE "ExecutionType" ADD VALUE 'BROWSER';
