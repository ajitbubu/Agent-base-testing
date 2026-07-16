import test from "node:test";
import assert from "node:assert/strict";
import { TenantRepository } from "../src/repository.js";

test("all project reads are scoped to the repository organization", async () => {
  let query;
  const client = { project: { findMany: async (args) => { query = args; return []; } } };
  const repository = new TenantRepository(client, "org-a");

  await repository.listProjects();

  assert.deepEqual(query.where, { organizationId: "org-a" });
});

test("test lookup scopes through the owning project organization", async () => {
  let query;
  const client = { testCase: { findFirst: async (args) => { query = args; return null; } } };
  const repository = new TenantRepository(client, "org-b");

  assert.equal(await repository.getTest("test-a"), undefined);
  assert.deepEqual(query.where, { id: "test-a", project: { organizationId: "org-b" } });
});

test("saving a changed test creates an immutable next version in a transaction", async () => {
  const created = [];
  const now = new Date("2026-07-14T00:00:00.000Z");
  const tx = {
    testCase: {
      findFirst: async () => ({ id: "test-a", projectId: "project-a", name: "Old", versions: [{ version: 2 }] }),
      update: async () => ({ id: "test-a", projectId: "project-a", name: "New", updatedAt: now })
    },
    testVersion: { create: async ({ data }) => { created.push(data); return data; } }
  };
  const client = {
    project: { findFirst: async () => ({ id: "project-a" }) },
    $transaction: async (callback) => callback(tx)
  };
  const repository = new TenantRepository(client, "org-a");

  const saved = await repository.saveTest({ id: "test-a", projectId: "project-a", name: "New", steps: [{ id: "one" }] });

  assert.equal(saved.version, 3);
  assert.equal(created[0].version, 3);
  assert.deepEqual(created[0].definition, { name: "New", steps: [{ id: "one" }] });
});
