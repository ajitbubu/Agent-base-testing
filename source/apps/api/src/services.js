import { validateTestDefinition } from "@aqp/test-schema";
import { NotFoundError, ValidationError } from "./errors.js";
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
  async listRuns(projectId) { await requireProject(this.repository, this.auth, projectId, Permissions.RUN_READ); return this.repository.listRuns(projectId); }
  async listApiDefinitions(projectId) { await requireProject(this.repository, this.auth, projectId, Permissions.API_READ); return this.repository.listApiDefinitions(projectId); }

  async saveTest(input) {
    const validation = validateTestDefinition(input);
    if (!validation.valid) throw new ValidationError("Invalid test definition", validation.errors);
    if (!input.projectId) throw new ValidationError("projectId is required", ["projectId is required."]);
    await requireProject(this.repository, this.auth, input.projectId, Permissions.TEST_WRITE);
    const saved = await this.repository.saveTest(input);
    if (!saved) throw new NotFoundError("Project");
    return saved;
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
