import { validateTestDefinition } from "@aqp/test-schema";
import { exportTest } from "./test-export.js";
import { assertSecretReferencesOnly } from "./execution.js";
import { NotFoundError, ValidationError, AuthorizationError } from "./errors.js";
import { summarizeOpenApi } from "./openapi.js";
import { Permissions, effectivePermissions, requirePermission, requireProject } from "./authorization.js";

export class ControlPlaneService {
  constructor(repository, { authContext, client, entitlementService, meteringService } = {}) {
    this.repository = repository;
    this.auth = authContext;
    this.client = client;
    this.entitlements = entitlementService;
    this.metering = meteringService;
  }

  listProjects() {
    if (this.auth.projectId) return this.repository.listProjects([this.auth.projectId]);
    if (effectivePermissions(this.auth).has(Permissions.PROJECT_READ)) return this.repository.listProjects();
    const ids = this.auth.projectRoles.map((item) => item.projectId);
    if (!ids.length) requirePermission(this.auth, Permissions.PROJECT_READ);
    return this.repository.listProjects(ids);
  }

  async getProject(id) {
    const project = await this.repository.getProject(id);
    if (!project) throw new NotFoundError("Project");
    if (this.auth.projectId && this.auth.projectId !== id) throw new NotFoundError("Project");
    requirePermission(this.auth, Permissions.PROJECT_READ, id);
    return project;
  }

  async createProject(input) {
    requirePermission(this.auth, Permissions.PROJECT_ADMIN);
    if (!input.name?.trim()) throw new ValidationError("name is required");
    const count = await this.client.project.count({ where: { organizationId: this.auth.organizationId } }); await this.entitlements?.assertLimit("projects.limit", count);
    const project = await this.repository.createProject(input); await this.metering?.record({ meterKey: "projects", idempotencyKey: `project:${project.id}`, quantity: 1, projectId: project.id, source: "project.created" }); return project;
  }

  async listTests(projectId) { await requireProject(this.repository, this.auth, projectId, Permissions.TEST_READ); return this.repository.listTests(projectId); }

  // Project-scoped global variables (roadmap E2). Read is RUN_READ (anyone who can
  // run needs to see what will be substituted); write is PROJECT_ADMIN. Sensitive
  // keys must use { secretRef } — rejected here at authoring, not only at dispatch.
  async getProjectVariables(projectId) {
    await requireProject(this.repository, this.auth, projectId, Permissions.RUN_READ);
    const project = await this.client.project.findFirst({ where: { id: projectId, organizationId: this.auth.organizationId }, select: { globalVariables: true } });
    if (!project) throw new NotFoundError("Project");
    return project.globalVariables || {};
  }

  async setProjectVariables(projectId, variables) {
    await requireProject(this.repository, this.auth, projectId, Permissions.PROJECT_ADMIN);
    if (!variables || typeof variables !== "object" || Array.isArray(variables)) throw new ValidationError("variables must be an object of key/value pairs");
    assertSecretReferencesOnly(variables, "globalVariables");
    const updated = await this.client.project.update({ where: { id: projectId }, data: { globalVariables: variables }, select: { globalVariables: true } });
    return updated.globalVariables;
  }
  async listRuns(projectId) { await requireProject(this.repository, this.auth, projectId, Permissions.RUN_READ); return this.repository.listRuns(projectId); }
  async listApiDefinitions(projectId) { await requireProject(this.repository, this.auth, projectId, Permissions.API_READ); return this.repository.listApiDefinitions(projectId); }

  async saveTest(input) {
    const validation = validateTestDefinition(input);
    if (!validation.valid) throw new ValidationError("Invalid test definition", validation.errors);
    if (!input.projectId) throw new ValidationError("projectId is required", ["projectId is required."]);
    // Write-boundary invariant (Phase 1 agentic, D4): a service/agent principal can NEVER
    // author a canonical test — its output must go through the AI review queue as a
    // PENDING_REVIEW candidate and be published by a human. Enforced explicitly here, not
    // merely by the CICD role lacking TEST_WRITE, so the guarantee survives a future role
    // change. This is the lock the autonomous agent could otherwise reach (repository.saveTest).
    if (this.auth?.kind === "service") throw new AuthorizationError("Service principals cannot author canonical tests; agent output must go through the review queue");
    await requireProject(this.repository, this.auth, input.projectId, Permissions.TEST_WRITE);
    const saved = await this.repository.saveTest(input);
    if (!saved) throw new NotFoundError("Project");
    return saved;
  }

  // Open-source code export (roadmap E1): a canonical test → runnable code the
  // user owns. Read-only — gated on TEST_READ for the owning project, org-scoped
  // by the repository. No write-boundary concern (it produces text, never a test).
  async exportTest(testId, { format } = {}) {
    const test = await this.repository.getTest(testId);
    if (!test) throw new NotFoundError("Test");
    await requireProject(this.repository, this.auth, test.projectId, Permissions.TEST_READ);
    return exportTest(test, { format });
  }

  async importApiDefinition(projectId, document) {
    await requireProject(this.repository, this.auth, projectId, Permissions.API_WRITE);
    const summary = summarizeOpenApi(document);
    const count = await this.client.apiDefinition.count({ where: { project: { organizationId: this.auth.organizationId } } }); await this.entitlements?.assertLimit("api-definitions.limit", count);
    const saved = await this.repository.saveApiDefinition({
      projectId,
      name: summary.title,
      specificationVersion: summary.specificationVersion,
      document
    });
    if (!saved) throw new NotFoundError("Project");
    return { ...summary, id: saved.id, projectId };
  }

}
