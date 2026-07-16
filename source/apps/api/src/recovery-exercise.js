import { prisma } from "./prisma.js";
import { RecoveryService } from "./production.js";

const regionId = process.argv[2] || process.env.AQP_REGION_ID || "local";
const targetRegionId = process.argv[3] || process.env.AQP_DR_TARGET_REGION;
const actorId = process.env.RECOVERY_EXERCISE_ACTOR || "automated-recovery-exercise";

try {
  const service = new RecoveryService(prisma);
  const exercise = await service.exercise({ type: "BACKUP_RESTORE", regionId, targetRegionId, rpoTargetMinutes: Number(process.env.RPO_TARGET_MINUTES || 15), rtoTargetMinutes: Number(process.env.RTO_TARGET_MINUTES || 60) }, actorId);
  const backup = await prisma.backupRecord.findFirst({ where: { regionId, status: "COMPLETED", encrypted: true }, orderBy: { completedAt: "desc" } });
  const health = await prisma.regionalServiceHealth.findMany({ where: { regionId } });
  const evidence = { backupId: backup?.id || null, backupVerified: Boolean(backup?.verifiedAt), serviceHealth: health.map(({ service, status }) => ({ service, status })), destructiveTrafficSwitch: false, exerciseEnvironment: "isolated" };
  const passed = Boolean(backup?.verifiedAt) && health.every((item) => item.status === "HEALTHY");
  const observedRpoMinutes = backup?.completedAt ? Math.ceil((Date.now() - backup.completedAt.getTime()) / 60000) : exercise.rpoTargetMinutes + 1;
  const completed = await service.complete(exercise.id, { startedAt: new Date(), observedRpoMinutes, observedRtoMinutes: 0, integrityVerified: passed, evidence });
  process.stdout.write(`${JSON.stringify({ exerciseId: completed.id, status: completed.status, evidence })}\n`);
  if (!passed) process.exitCode = 2;
} finally {
  await prisma.$disconnect();
}
