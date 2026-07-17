import { ExecutionService } from "./execution.js";
import { TenantRepository } from "./repository.js";
import { EntitlementService, MeteringService, RegionRoutingService, FeatureFlagService } from "./production.js";

// The step handlers the AgentRunProcessor runs for each state. Kept out of agent-run.js
// so the state machine stays pure (mechanics only) and these carry the integration.
//
// T3 ships the DISPATCHED handler (real test dispatch via createRun). PLANNING / GENERATING /
// ANALYZING remain the T1 no-op defaults until T4 wires the LLM job offload.

// A run in one of these statuses is still executing — the AgentRun stays parked until the
// count of these hits zero (D7 batched fan-in, one aggregate query per session per pass).
const ACTIVE_RUN_STATUSES = ["QUEUED", "ASSIGNED", "RUNNING", "RETRYING"];

// The agent acts as its own dedicated service account (D5). kind:"service" grants the
// CICD_SERVICE_ACCOUNT role (RUN_EXECUTE, SECRET_USE, ...) — and notably NOT TEST_WRITE, so
// the agent structurally cannot save a canonical test (the T5 write-boundary invariant).
export function agentServiceContext(serviceAccount) {
  return {
    kind: "service",
    subjectId: serviceAccount.id,
    serviceAccountId: serviceAccount.id,
    organizationId: serviceAccount.organizationId,
    projectId: serviceAccount.projectId,
    organizationRole: null,
    projectRoles: [],
    platformRoles: [],
  };
}

// The integration the outside voice flagged: the controller process has no ExecutionService.
// Reconstruct a fully authenticated one for the agent SA so createRun inherits every control
// (quota, secrets, pools, region, metering) rather than bypassing them.
export function buildAgentExecutionService(client, queue, serviceAccount) {
  return new ExecutionService({
    client,
    repository: new TenantRepository(client, serviceAccount.organizationId),
    queue,
    authContext: agentServiceContext(serviceAccount),
    entitlementService: new EntitlementService(client, serviceAccount.organizationId),
    meteringService: new MeteringService(client, serviceAccount.organizationId),
    regionRoutingService: new RegionRoutingService(client),
    featureFlagService: new FeatureFlagService(client),
  });
}

// DISPATCHED handler. Idempotent and re-entrant: parks (ready:false) while dispatched runs
// execute, advances (ready:true) once all are terminal.
//   - Dispatch is idempotent: createRun dedupes on (org, idempotencyKey), so re-entry after a
//     partial dispatch (e.g. a mid-batch 429) simply completes the remaining runs.
//   - 429 EXECUTION_QUOTA_EXCEEDED is transient and SHARED — park and retry, never fail.
//   - Any other createRun error (bad test, revoked secret, entitlement off) fails the run.
export function createDispatchHandler({ client, queue, buildService = buildAgentExecutionService }) {
  return async (run) => {
    const testIds = run.plan?.testIds || [];
    if (!testIds.length) return { ready: true }; // nothing to dispatch — advance to ANALYZING

    const dispatched = await client.testRun.count({ where: { agentRunId: run.id } });
    if (dispatched < testIds.length) {
      const serviceAccount = await client.serviceAccount.findUnique({ where: { id: run.serviceAccountId } });
      if (!serviceAccount) throw new Error(`Agent service account ${run.serviceAccountId} not found or revoked`);
      const service = buildService(client, queue, serviceAccount);
      for (const testId of testIds) {
        try {
          // Stable per-(AgentRun, test) key → dispatch is exactly-once even across re-entry / N controllers.
          await service.createRun({ testId, agentRunId: run.id }, `agent:${run.id}:${testId}`);
        } catch (error) {
          if (error?.code === "EXECUTION_QUOTA_EXCEEDED" || error?.status === 429) return { ready: false }; // transient — retry next pass
          throw error; // real failure → the run fails
        }
      }
    }

    const active = await client.testRun.count({ where: { agentRunId: run.id, status: { in: ACTIVE_RUN_STATUSES } } });
    return { ready: active === 0 };
  };
}

export { ACTIVE_RUN_STATUSES };
