import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { AuditService } from "../src/audit.js";
import { ComplianceService } from "../src/compliance.js";
import { EvidenceService } from "../src/evidence.js";
import { LocalDevelopmentSecretProvider, SecretProviderRegistry, SecretService } from "../src/secrets.js";
import { RetentionService } from "../src/retention.js";

const enabled = process.env.RUN_DATABASE_INTEGRATION === "1"; const prisma = enabled ? new PrismaClient() : null;
const auth = { kind: "user", subjectId: "m5-owner", organizationId: "m5-org", organizationRole: "OWNER", projectRoles: [] };
const signingKey = "milestone-five-signing-key-at-least-32-characters";
let audit; let secretService; let evidence; let retention; let compliance; let localProvider;

before(async () => {
  if (!enabled) return;
  const oldArtifacts = await prisma.evidenceArtifact.findMany({ where: { organizationId: "m5-org" }, select: { id: true } });
  await prisma.artifactHash.deleteMany({ where: { organizationId: "m5-org", artifactId: { in: oldArtifacts.map((item) => item.id) } } });
  await prisma.evidenceArtifact.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.evidenceBundle.deleteMany({ where: { organizationId: "m5-org" } });
  await prisma.secretAccessEvent.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.secretRotationJob.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.secretReference.deleteMany({ where: { organizationId: "m5-org" } });
  await prisma.deletionCertificate.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.retentionJob.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.retentionAssignment.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.legalHold.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.retentionPolicy.deleteMany({ where: { organizationId: "m5-org" } });
  await prisma.complianceReport.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.auditIntegrityCheck.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.auditBatch.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.auditEvent.deleteMany({ where: { organizationId: "m5-org" } });
  await prisma.executionSnapshot.deleteMany({ where: { organizationId: "m5-org" } }); await prisma.testRun.deleteMany({ where: { organizationId: "m5-org" } });
  await prisma.organization.upsert({ where: { id: "m5-org" }, update: {}, create: { id: "m5-org", name: "Milestone 5" } });
  await prisma.project.upsert({ where: { id: "m5-project" }, update: {}, create: { id: "m5-project", organizationId: "m5-org", name: "Compliance" } });
  await prisma.user.upsert({ where: { issuer_subject: { issuer: "test", subject: "m5-owner" } }, update: {}, create: { id: "m5-owner", issuer: "test", subject: "m5-owner" } });
  await prisma.organizationMembership.upsert({ where: { organizationId_userId: { organizationId: "m5-org", userId: "m5-owner" } }, update: { role: "OWNER" }, create: { organizationId: "m5-org", userId: "m5-owner", role: "OWNER" } });
  await prisma.testCase.upsert({ where: { id: "m5-test" }, update: {}, create: { id: "m5-test", projectId: "m5-project", name: "Evidence test" } });
  await prisma.testVersion.upsert({ where: { testCaseId_version: { testCaseId: "m5-test", version: 1 } }, update: {}, create: { id: "m5-version", testCaseId: "m5-test", version: 1, definition: { name: "Evidence", steps: [] } } });
  await prisma.testRun.upsert({ where: { id: "m5-run" }, update: { status: "PASSED" }, create: { id: "m5-run", organizationId: "m5-org", projectId: "m5-project", testCaseId: "m5-test", testVersionId: "m5-version", status: "PASSED", snapshot: { name: "Evidence", password: "must-mask" }, variables: {}, result: { status: "passed", headers: { authorization: "Bearer result-secret" } }, initiatedByUserId: "m5-owner", completedAt: new Date() } });
  await prisma.executionSnapshot.upsert({ where: { runId: "m5-run" }, update: {}, create: { id: "m5-snapshot", runId: "m5-run", organizationId: "m5-org", projectId: "m5-project", testDefinitionVersion: 1, testDefinition: { name: "Evidence" }, runtimeVariables: {}, secretReferences: ["secret://organization/m5-org/project/m5-project/api-key"], workerRuntimeVersion: "test", executionType: "FUNCTIONAL", initiatingPrincipal: { kind: "user", id: "m5-owner" } } });
  await prisma.complianceFramework.upsert({ where: { id: "m5-framework" }, update: {}, create: { id: "m5-framework", name: "M5 Test Framework", version: "1", description: "Test mapping", disclaimer: "Evidence only; does not certify compliance." } });
  await prisma.complianceControl.upsert({ where: { id: "m5-framework:audit" }, update: {}, create: { id: "m5-framework:audit", frameworkId: "m5-framework", externalId: "A-1", title: "Audit", description: "Audit evidence" } });
  await prisma.controlMapping.upsert({ where: { id: "m5-map" }, update: {}, create: { id: "m5-map", controlId: "m5-framework:audit", capability: "audit", evidenceType: "audit_integrity", implementation: "hash chain" } });
  audit = new AuditService(prisma, { signingKey, signingKeyId: "test-key" }); localProvider = new LocalDevelopmentSecretProvider({ environment: {} });
  secretService = new SecretService(prisma, { organizationId: "m5-org", authContext: auth, registry: new SecretProviderRegistry({ local: localProvider }), audit });
  evidence = new EvidenceService(prisma, { organizationId: "m5-org", authContext: auth, audit, signingKey, signingKeyId: "test-key" });
  retention = new RetentionService(prisma, { organizationId: "m5-org", authContext: auth, audit }); compliance = new ComplianceService(prisma, { organizationId: "m5-org", authContext: auth, audit });
});
after(async () => prisma?.$disconnect());

test("provider-backed secret resolution leaves no plaintext in PostgreSQL", { skip: !enabled }, async () => {
  const uri = "secret://organization/m5-org/project/m5-project/api-key";
  const secret = await secretService.create({ name: "API key", projectId: "m5-project", referenceUri: uri, providerValue: "database-must-never-see-this" });
  const columns = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'secret_references'`;
  assert.equal(columns.some((column) => /value|plaintext/i.test(column.column_name)), false);
  assert.equal(JSON.stringify(await prisma.secretReference.findUnique({ where: { id: secret.id } })).includes("database-must-never-see-this"), false);
  await prisma.testRun.update({ where: { id: "m5-run" }, data: { status: "RUNNING" } });
  assert.equal(await secretService.resolveForExecution(secret.id, { runId: "m5-run", projectId: "m5-project" }), "database-must-never-see-this");
  await prisma.testRun.update({ where: { id: "m5-run" }, data: { status: "PASSED" } });
  await secretService.changeStatus(secret.id, "REVOKED");
  await assert.rejects(() => secretService.resolveForExecution(secret.id, { runId: "m5-run", projectId: "m5-project" }), /unavailable/);
});

test("evidence manifests hash masked artifacts and detect corruption", { skip: !enabled }, async () => {
  const bundle = await evidence.generate("m5-run"); const verification = await evidence.verify(bundle.id);
  assert.equal(verification.verified, true);
  const artifacts = await prisma.evidenceArtifact.findMany({ where: { bundleId: bundle.id } });
  assert.equal(JSON.stringify(artifacts, (_key, value) => typeof value === "bigint" ? value.toString() : value).includes("must-mask"), false);
  await prisma.evidenceArtifact.update({ where: { id: artifacts[0].id }, data: { content: { corrupted: true } } });
  assert.equal((await evidence.verify(bundle.id)).verified, false);
});

test("legal holds override retention, then deletion produces a certificate", { skip: !enabled }, async () => {
  await prisma.testRun.upsert({ where: { id: "m5-old-run" }, update: { createdAt: new Date(0) }, create: { id: "m5-old-run", organizationId: "m5-org", projectId: "m5-project", testCaseId: "m5-test", testVersionId: "m5-version", status: "PASSED", snapshot: {}, variables: {}, createdAt: new Date(0), completedAt: new Date(0) } });
  await prisma.executionSnapshot.upsert({ where: { runId: "m5-old-run" }, update: {}, create: { id: "m5-old-snapshot", runId: "m5-old-run", organizationId: "m5-org", projectId: "m5-project", testDefinitionVersion: 1, testDefinition: {}, workerRuntimeVersion: "test", executionType: "FUNCTIONAL", initiatingPrincipal: { kind: "user", id: "m5-owner" } } });
  await retention.createPolicy({ name: "Immediate", projectId: "m5-project", resourceType: "test_run", retainDays: 0 });
  const hold = await retention.createHold({ name: "Investigation", reason: "Preserve evidence", projectId: "m5-project", scope: { resourceType: "test_run", resourceIds: ["m5-old-run"] } });
  assert.equal((await retention.evaluate()).preservedByLegalHold >= 1, true);
  await retention.releaseHold(hold.id); await retention.evaluate(); const job = await prisma.retentionJob.findUnique({ where: { id: "retention-m5-old-run" } });
  const certificate = await retention.processJob(job.id); assert.equal(certificate.result, "DELETED"); assert.equal(await prisma.testRun.findUnique({ where: { id: "m5-old-run" } }), null);
});

test("compliance reports reference evidence and explicitly avoid certification claims", { skip: !enabled }, async () => {
  const report = await compliance.generate({ frameworkId: "m5-framework", reportType: "audit_integrity", projectId: "m5-project", periodStart: new Date(Date.now() - 86400000).toISOString(), periodEnd: new Date(Date.now() + 86400000).toISOString() });
  assert.match(report.content.disclaimer, /do not certify compliance/i); assert.equal(report.content.controls.length, 1); assert.equal(Array.isArray(report.evidenceRefs), true);
});

test("cross-tenant evidence and secret metadata are non-enumerating", { skip: !enabled }, async () => {
  const otherEvidence = new EvidenceService(prisma, { organizationId: "other-org", authContext: { ...auth, organizationId: "other-org" } });
  const ownedBundle = await evidence.byRun("m5-run");
  await assert.rejects(() => otherEvidence.get(ownedBundle.id), /not found/);
  const otherSecrets = new SecretService(prisma, { organizationId: "other-org", authContext: { ...auth, organizationId: "other-org" } });
  const ownedSecret = (await secretService.list("m5-project"))[0];
  assert.equal(await otherSecrets.get(ownedSecret.id), null);
});
