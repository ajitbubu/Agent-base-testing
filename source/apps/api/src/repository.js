import { nanoid } from "nanoid";
import { PersistenceError } from "./errors.js";

function latestVersionInclude() {
  return { versions: { orderBy: { version: "desc" }, take: 1 } };
}

function toTest(record) {
  const latest = record?.versions?.[0];
  if (!record || !latest) return undefined;
  return {
    ...latest.definition,
    id: record.id,
    projectId: record.projectId,
    name: record.name,
    version: latest.version,
    updatedAt: record.updatedAt.toISOString()
  };
}

function toRun(record) {
  return {
    id: record.id,
    projectId: record.projectId,
    testId: record.testCaseId,
    testVersion: record.testVersion?.version,
    status: record.status.toLowerCase(),
    executionType: record.executionType?.toLowerCase(),
    result: record.result,
    error: record.error,
    createdAt: record.createdAt.toISOString(),
    startedAt: record.startedAt?.toISOString(),
    completedAt: record.completedAt?.toISOString()
  };
}

export class TenantRepository {
  constructor(client, organizationId) {
    if (!organizationId) throw new TypeError("organizationId is required");
    this.client = client;
    this.organizationId = organizationId;
  }

  async listProjects(projectIds) {
    return this.client.project.findMany({
      where: { organizationId: this.organizationId, ...(projectIds ? { id: { in: projectIds } } : {}) },
      orderBy: { createdAt: "asc" }
    });
  }

  async getProject(id) {
    return this.client.project.findFirst({ where: { id, organizationId: this.organizationId } });
  }

  async createProject(input) {
    return this.client.project.create({ data: { id: input.id || nanoid(), organizationId: this.organizationId, name: input.name, description: input.description } });
  }

  async listApiDefinitions(projectId) {
    return this.client.apiDefinition.findMany({
      where: { projectId, project: { organizationId: this.organizationId } },
      orderBy: { createdAt: "desc" }
    });
  }

  async saveApiDefinition(input) {
    const project = await this.getProject(input.projectId);
    if (!project) return undefined;
    return this.client.apiDefinition.create({
      data: {
        id: input.id || nanoid(),
        projectId: input.projectId,
        name: input.name,
        specificationVersion: input.specificationVersion,
        document: input.document
      }
    });
  }

  async listTests(projectId) {
    const records = await this.client.testCase.findMany({
      where: { projectId, project: { organizationId: this.organizationId } },
      include: latestVersionInclude(),
      orderBy: { createdAt: "asc" }
    });
    return records.map(toTest);
  }

  async getTest(id) {
    const record = await this.client.testCase.findFirst({
      where: { id, project: { organizationId: this.organizationId } },
      include: latestVersionInclude()
    });
    return toTest(record);
  }

  async getTestRecord(id) {
    return this.client.testCase.findFirst({ where: { id, project: { organizationId: this.organizationId } }, include: latestVersionInclude() });
  }

  async saveTest(test) {
    const project = await this.getProject(test.projectId);
    if (!project) return undefined;

    try {
      return await this.client.$transaction(async (tx) => {
        const id = test.id || nanoid();
        const existing = await tx.testCase.findFirst({
          where: { id, project: { organizationId: this.organizationId } },
          include: latestVersionInclude()
        });
        const record = existing
          ? await tx.testCase.update({ where: { id }, data: { name: test.name } })
          : await tx.testCase.create({ data: { id, projectId: test.projectId, name: test.name } });
        const version = (existing?.versions?.[0]?.version || 0) + 1;
        const definition = { ...test };
        delete definition.id;
        delete definition.projectId;
        delete definition.version;
        delete definition.updatedAt;
        await tx.testVersion.create({
          data: { id: nanoid(), testCaseId: id, version, definition }
        });
        return { ...definition, id, projectId: record.projectId, name: record.name, version, updatedAt: record.updatedAt.toISOString() };
      });
    } catch (error) {
      throw new PersistenceError("Could not save test version", error);
    }
  }

  async startRun(test, variables) {
    try {
      return await this.client.$transaction(async (tx) => {
        const testCase = await tx.testCase.findFirst({
          where: { id: test.id, project: { organizationId: this.organizationId } },
          include: latestVersionInclude()
        });
        if (!testCase?.versions[0]) return undefined;
        return tx.testRun.create({
          data: {
            id: nanoid(),
            organizationId: this.organizationId,
            projectId: testCase.projectId,
            testCaseId: testCase.id,
            testVersionId: testCase.versions[0].id,
            status: "RUNNING",
            snapshot: test,
            variables,
            startedAt: new Date()
          },
          include: { testVersion: true }
        });
      });
    } catch (error) {
      throw new PersistenceError("Could not start test run", error);
    }
  }

  async completeRun(id, result, status) {
    const owned = await this.client.testRun.findFirst({ where: { id, project: { organizationId: this.organizationId } } });
    if (!owned) return undefined;
    const record = await this.client.testRun.update({
      where: { id: owned.id },
      data: { result, status, completedAt: new Date() },
      include: { testVersion: true }
    });
    return toRun(record);
  }

  async failRun(id, message) {
    const owned = await this.client.testRun.findFirst({ where: { id, project: { organizationId: this.organizationId } } });
    if (!owned) return undefined;
    await this.client.testRun.update({
      where: { id: owned.id },
      data: { status: "FAILED", error: message, completedAt: new Date() }
    });
  }

  async listRuns(projectId) {
    const records = await this.client.testRun.findMany({
      where: { projectId, project: { organizationId: this.organizationId } },
      include: { testVersion: true },
      orderBy: { createdAt: "desc" }
    });
    return records.map(toRun);
  }

  async getExecutionRun(id) {
    return this.client.testRun.findFirst({ where: { id, organizationId: this.organizationId }, include: { testVersion: true } });
  }

  async listExecutionRuns(projectId) {
    return this.client.testRun.findMany({ where: { projectId, organizationId: this.organizationId }, include: { testVersion: true }, orderBy: { createdAt: "desc" } });
  }

  async listExecutionEvents(runId, afterId = 0n) {
    const owned = await this.getExecutionRun(runId); if (!owned) return [];
    const events = await this.client.executionEvent.findMany({ where: { runId, id: { gt: afterId } }, orderBy: { id: "asc" }, take: 500 });
    return events.map((event) => ({ ...event, id: event.id.toString() }));
  }

  async getServiceAccount(id) {
    return this.client.serviceAccount.findFirst({ where: { id, organizationId: this.organizationId } });
  }

  async revokeServiceToken(id) {
    const token = await this.client.serviceAccountToken.findFirst({ where: { id, serviceAccount: { organizationId: this.organizationId } } });
    if (!token) return undefined;
    return this.client.serviceAccountToken.update({ where: { id }, data: { revokedAt: new Date() } });
  }
}
