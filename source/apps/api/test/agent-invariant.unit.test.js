import test from "node:test";
import assert from "node:assert/strict";
import { ControlPlaneService } from "../src/services.js";
import { agentServiceContext } from "../src/agent-handlers.js";
import { effectivePermissions, requirePermission, Permissions } from "../src/authorization.js";

// The write-boundary invariant (Phase 1 agentic, D4): the agent — a service principal — can
// never author a canonical test. Its output must go through the AI review queue and be
// published by a human. These tests PROVE the invariant, they don't just assume it.

const AGENT = agentServiceContext({ id: "service-agent-demo", organizationId: "org-demo", projectId: "project-demo" });

test("the agent service context does NOT carry TEST_WRITE", () => {
  const perms = effectivePermissions(AGENT, "project-demo");
  assert.equal(perms.has(Permissions.TEST_WRITE), false);
  // It CAN run tests — that's the whole point of the agent.
  assert.equal(perms.has(Permissions.RUN_EXECUTE), true);
});

test("requirePermission(agent, TEST_WRITE) throws", () => {
  assert.throws(() => requirePermission(AGENT, Permissions.TEST_WRITE, "project-demo"), /./);
});

test("ControlPlaneService.saveTest rejects a service principal BEFORE any write", async () => {
  // A repository that would explode if reached — proving the guard fires first, so no
  // canonical write ever happens for a service principal.
  const repository = {
    getProject: async () => { throw new Error("must not reach the repository"); },
    saveTest: async () => { throw new Error("must not reach saveTest"); },
  };
  const service = new ControlPlaneService(repository, { authContext: AGENT, client: {} });
  const validDefinition = {
    projectId: "project-demo",
    name: "Agent-authored test (should be rejected)",
    steps: [{ id: "s1", name: "get", request: { method: "GET", url: "https://example.test/health" }, assertions: [{ type: "status", operator: "equals", expected: 200 }] }],
  };
  await assert.rejects(() => service.saveTest(validDefinition), /Service principals cannot author canonical tests/);
});

test("a human (user) principal with TEST_WRITE is NOT blocked by the invariant", () => {
  // Sanity: the guard targets service principals only. A user with a test-writing role keeps
  // TEST_WRITE — the invariant must not break normal human authoring.
  const engineer = { kind: "user", subjectId: "u1", organizationId: "org-demo", projectRoles: [{ projectId: "project-demo", role: "TEST_ENGINEER" }] };
  assert.equal(effectivePermissions(engineer, "project-demo").has(Permissions.TEST_WRITE), true);
});
