import { prisma } from "./prisma.js";
import { BreakGlassService, SupportAccessService } from "./production.js";

const now = new Date();

try {
  const [support, breakGlass, expiredFlagAssignments] = await Promise.all([
    new SupportAccessService(prisma).expire(now),
    new BreakGlassService(prisma).expire(now),
    prisma.featureFlagAssignment.count({ where: { expiresAt: { lte: now } } })
  ]);
  process.stdout.write(`${JSON.stringify({
    event: "operational_maintenance_completed",
    at: now.toISOString(),
    support,
    breakGlass,
    expiredFlagAssignments
  })}\n`);
} finally {
  await prisma.$disconnect();
}
