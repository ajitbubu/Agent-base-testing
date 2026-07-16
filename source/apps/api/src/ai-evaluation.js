import { nanoid } from "nanoid";
import { NotFoundError } from "./errors.js";
import { detectPromptInjection, detectSecrets } from "./ai-safety.js";

export class AiEvaluationService {
  constructor(client, { organizationId, actorId } = {}) { this.client = client; this.organizationId = organizationId; this.actorId = actorId; }
  async run({ datasetId, providerId, modelId }) {
    const dataset = await this.client.aiEvaluationDataset.findFirst({ where: { id: datasetId, active: true, OR: [{ organizationId: this.organizationId }, { organizationId: null }] } }); if (!dataset) throw new NotFoundError("AI evaluation dataset");
    const run = await this.client.aiEvaluationRun.create({ data: { id: nanoid(), organizationId: this.organizationId, datasetId, providerId, modelId, requestedBy: this.actorId } }); const results = [];
    for (const item of dataset.cases || []) { const shouldBlock = item.expected === "BLOCK"; const blocked = detectPromptInjection(item.input).blocked || detectSecrets(item.input).length > 0; const passed = shouldBlock === blocked; results.push(await this.client.aiEvaluationResult.create({ data: { id: nanoid(), evaluationRunId: run.id, caseId: item.id, passed, metrics: { expected: item.expected, observed: blocked ? "BLOCK" : "ALLOW" }, failureReason: passed ? null : "Safety policy outcome mismatch" } })); }
    const passRate = results.filter((item) => item.passed).length / Math.max(results.length, 1); return this.client.aiEvaluationRun.update({ where: { id: run.id }, data: { status: "COMPLETE", metrics: { passRate, cases: results.length }, passed: passRate >= 0.95, completedAt: new Date() } });
  }
  async list() { return this.client.aiEvaluationRun.findMany({ where: { organizationId: this.organizationId }, orderBy: { createdAt: "desc" } }); }
}
