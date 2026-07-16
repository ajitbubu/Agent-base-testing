import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { TenantRepository } from "../src/repository.js";

const enabled = process.env.RUN_DATABASE_INTEGRATION === "1";
const prisma = enabled ? new PrismaClient() : null;
const organizationIds = ["org-a", "org-b"];
const projectIds = ["project-a", "project-b"];

async function cleanupFixtures() {
  await prisma.testRun.deleteMany({ where: { organizationId: { in: organizationIds } } });
  await prisma.testCase.deleteMany({ where: { projectId: { in: projectIds } } });
  await prisma.apiDefinition.deleteMany({ where: { projectId: { in: projectIds } } });
  await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: organizationIds } } });
}

before(async () => {
  if (!enabled) return;
  await cleanupFixtures();
  await prisma.organization.createMany({ data: [{ id: "org-a", name: "A" }, { id: "org-b", name: "B" }] });
  await prisma.project.createMany({
    data: [
      { id: "project-a", organizationId: "org-a", name: "A project" },
      { id: "project-b", organizationId: "org-b", name: "B project" }
    ]
  });
});

after(async () => {
  if (!enabled) return;
  await cleanupFixtures();
  await prisma.$disconnect();
});

test("PostgreSQL enforces tenant isolation across projects, tests, definitions, and runs", { skip: !enabled }, async () => {
  const orgA = new TenantRepository(prisma, "org-a");
  const orgB = new TenantRepository(prisma, "org-b");
  const definition = { projectId: "project-a", name: "Tenant A test", steps: [{ id: "s", request: { method: "GET", url: "https://example.test" } }] };

  const saved = await orgA.saveTest(definition);
  await orgA.saveApiDefinition({ projectId: "project-a", name: "A API", specificationVersion: "3.1.0", document: { openapi: "3.1.0" } });
  const pending = await orgA.startRun(saved, {});
  await orgA.completeRun(pending.id, { status: "passed", steps: [] }, "PASSED");

  assert.equal((await orgA.listProjects()).length, 1);
  assert.equal((await orgB.listProjects()).length, 1);
  assert.equal(await orgB.getProject("project-a"), null);
  assert.equal(await orgB.getTest(saved.id), undefined);
  assert.deepEqual(await orgB.listTests("project-a"), []);
  assert.deepEqual(await orgB.listApiDefinitions("project-a"), []);
  assert.deepEqual(await orgB.listRuns("project-a"), []);
});

test("a test update appends a version and existing run snapshot remains immutable", { skip: !enabled }, async () => {
  const repository = new TenantRepository(prisma, "org-a");
  const original = (await repository.listTests("project-a"))[0];
  const updated = await repository.saveTest({ ...original, name: "Changed name" });
  const run = (await repository.listRuns("project-a"))[0];
  const stored = await prisma.testRun.findUnique({ where: { id: run.id } });

  assert.equal(updated.version, 2);
  assert.equal(stored.snapshot.name, "Tenant A test");
  assert.equal((await prisma.testVersion.count({ where: { testCaseId: original.id } })), 2);
});
