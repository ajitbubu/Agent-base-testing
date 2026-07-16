import { createApp } from "./app.js";
import { prisma } from "./prisma.js";
import { createIdentityProvider } from "./auth.js";
import { RedisExecutionQueue } from "./queue.js";
import { AuditService } from "./audit.js";
import { maskingEngine } from "./masking.js";
import { RetentionService } from "./retention.js";

const port = Number(process.env.API_PORT || 4000);
if (process.env.NODE_ENV === "production" && (!process.env.EXECUTION_ENVELOPE_SECRET || process.env.EXECUTION_ENVELOPE_SECRET.length < 32)) throw new Error("EXECUTION_ENVELOPE_SECRET must be configured in production");
if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_SECRETS === "1") throw new Error("Local development secrets cannot be enabled in production");
if (process.env.NODE_ENV === "production" && (!process.env.AUDIT_SIGNING_KEY || process.env.AUDIT_SIGNING_KEY.length < 32)) throw new Error("AUDIT_SIGNING_KEY must be configured in production");
if (process.env.NODE_ENV === "production" && (!process.env.EVIDENCE_SIGNING_KEY || process.env.EVIDENCE_SIGNING_KEY.length < 32)) throw new Error("EVIDENCE_SIGNING_KEY must be configured in production");
const identityProvider = createIdentityProvider();
const executionQueue = await new RedisExecutionQueue().connect();
const server = createApp({ identityProvider, executionQueue }).listen(port, () => console.log(`API listening on ${port}`));
const auditService = new AuditService(prisma);
const auditTimer = setInterval(async () => {
  const organizations = await prisma.organization.findMany({ select: { id: true } });
  for (const organization of organizations) {
    try { await auditService.verify(organization.id); await auditService.seal(organization.id); }
    catch (error) { console.error(maskingEngine.forLog({ message: "audit integrity maintenance failed", organizationId: organization.id, error: error.message })); }
  }
}, Number(process.env.AUDIT_VERIFY_INTERVAL_MS || 3600000));
auditTimer.unref();
const retentionTimer = setInterval(async () => {
  const organizations = await prisma.organization.findMany({ select: { id: true } });
  for (const organization of organizations) {
    try { await new RetentionService(prisma, { organizationId: organization.id, authContext: { kind: "system", subjectId: "retention-scheduler" }, audit: auditService }).evaluate(); }
    catch (error) { console.error(maskingEngine.forLog({ message: "retention evaluation failed", organizationId: organization.id, error: error.message })); }
  }
}, Number(process.env.RETENTION_EVALUATION_INTERVAL_MS || 86400000));
retentionTimer.unref();

async function shutdown() {
  clearInterval(auditTimer);
  clearInterval(retentionTimer);
  server.close(async () => {
    await prisma.$disconnect();
    await executionQueue.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
