import test from "node:test";
import assert from "node:assert/strict";
import { ControlPlaneService } from "../src/services.js";

test("control-plane project reads retain tenant-aware permission filtering", async () => {
  const repository = { listProjects: async (ids) => ids || ["all"] };
  const service = new ControlPlaneService(repository, { authContext: { kind: "user", organizationRole: null, projectRoles: [{ projectId: "project-a", role: "VIEWER" }] } });
  assert.deepEqual(await service.listProjects(), ["project-a"]);
});
