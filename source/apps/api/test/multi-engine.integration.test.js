import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { TenantRepository } from "../src/repository.js";
import { MultiEngineService } from "../src/multi-engine.js";

const enabled = process.env.RUN_DATABASE_INTEGRATION === "1"; const prisma = enabled ? new PrismaClient() : null;
const owner = { kind: "user", subjectId: "m7-owner", organizationId: "m7-org", organizationRole: "OWNER", projectRoles: [] };
let service;

async function cleanup() {
  for (const model of ["qualityGateResult", "qualityGateRun", "qualityGateProfile", "securityFindingEvent", "securitySuppression", "securityFinding", "securityScan", "contractVerification", "contractPromotion", "contractInteraction", "contractVersion", "contractDefinition", "performanceSummary", "performanceBaseline", "performanceThreshold", "performanceRun", "performanceTest", "graphqlSchemaVersion", "graphqlSchema", "messagingTestDefinition", "messagingConnection", "databaseQueryTemplate", "databaseConnection", "enginePolicyAssignment"]) await prisma[model].deleteMany({ where: { organizationId: { in: ["m7-org", "m7-other"] } } });
  await prisma.projectRoleAssignment.deleteMany({ where: { userId: "m7-owner" } }); await prisma.organizationMembership.deleteMany({ where: { userId: "m7-owner" } });
}

before(async () => {
  if (!enabled) return; await prisma.organization.upsert({ where: { id: "m7-org" }, update: {}, create: { id: "m7-org", name: "Milestone 7" } }); await prisma.organization.upsert({ where: { id: "m7-other" }, update: {}, create: { id: "m7-other", name: "Other tenant" } });
  await prisma.project.upsert({ where: { id: "m7-project" }, update: {}, create: { id: "m7-project", organizationId: "m7-org", name: "Multi-engine" } }); await prisma.project.upsert({ where: { id: "m7-other-project" }, update: {}, create: { id: "m7-other-project", organizationId: "m7-other", name: "Other" } });
  await prisma.user.upsert({ where: { issuer_subject: { issuer: "test", subject: "m7-owner" } }, update: {}, create: { id: "m7-owner", issuer: "test", subject: "m7-owner" } }); await prisma.organizationMembership.upsert({ where: { organizationId_userId: { organizationId: "m7-org", userId: "m7-owner" } }, update: { role: "OWNER" }, create: { organizationId: "m7-org", userId: "m7-owner", role: "OWNER" } });
  await cleanup(); await prisma.organizationMembership.upsert({ where: { organizationId_userId: { organizationId: "m7-org", userId: "m7-owner" } }, update: { role: "OWNER" }, create: { organizationId: "m7-org", userId: "m7-owner", role: "OWNER" } });
  const repository = new TenantRepository(prisma, "m7-org"); service = new MultiEngineService(prisma, { organizationId: "m7-org", authContext: owner, repository });
});
after(async () => { if (!enabled) return; await cleanup(); await prisma.$disconnect(); });

test("contract publication is immutable and tenant scoped", { skip: !enabled }, async () => {
  const contract = await service.createContract({ projectId: "m7-project", name: "Orders consumer", type: "CDC" }); const version = await service.publishContract(contract.id, { version: "1.0.0", branch: "main", content: { interactions: [{ description: "get order" }] } });
  assert.equal(version.status, "PUBLISHED"); assert.equal(version.contentHash.length, 64);
  const other = new MultiEngineService(prisma, { organizationId: "m7-other", authContext: { ...owner, organizationId: "m7-other" }, repository: new TenantRepository(prisma, "m7-other") }); await assert.rejects(() => other.contract(contract.id), /not found/i);
});

test("security scan policy is non-destructive and production deny-by-default", { skip: !enabled }, async () => {
  await assert.rejects(() => service.createSecurityScan({ projectId: "m7-project", testId: "test", authorizedTarget: "https://example.test", environment: "production" }), (error) => error.code === "PRODUCTION_SCAN_DISABLED");
  const scan = await service.createSecurityScan({ projectId: "m7-project", testId: "test", authorizedTarget: "https://example.test", environment: "staging", maxRequests: 99999, maxConcurrency: 99 }); assert.equal(scan.authorization.destructiveChecks, false); assert.equal(scan.authorization.maxRequests, 1000); assert.equal(scan.authorization.maxConcurrency, 10);
});

test("quality gates persist per-rule evidence and deterministic outcomes", { skip: !enabled }, async () => {
  const profile = await service.createQualityGate({ projectId: "m7-project", name: "Release", rules: [{ key: "security", path: "security.high", operator: "lte", value: 0 }, { key: "perf", path: "performance.regression", operator: "lte", value: 10, advisory: true }] });
  const evaluated = await service.evaluateQualityGate(profile.id, { projectId: "m7-project", releaseId: "release-1", evidence: { security: { high: 1 }, performance: { regression: 12 } } }); assert.equal(evaluated.outcome, "FAILED"); assert.deepEqual(evaluated.results.map((item) => item.status), ["FAILED", "WARNED"]); assert.equal(await prisma.qualityGateResult.count({ where: { qualityGateRunId: evaluated.id } }), 2);
});

test("messaging and database inventories expose references rather than credentials", { skip: !enabled }, async () => {
  await assert.rejects(() => service.messagingConnection({ projectId: "m7-project", name: "Kafka", protocol: "kafka", password: "plaintext" }), /secretReferences/);
  const connection = await service.databaseConnection({ projectId: "m7-project", name: "Read replica", secretReferences: ["secret://organization/m7-org/project/m7-project/db"] }); assert.equal(connection.readOnly, true);
  await assert.rejects(() => service.queryTemplate({ projectId: "m7-project", connectionId: connection.id, name: "unsafe", query: "DELETE FROM users" }), /Unsafe query/);
});
