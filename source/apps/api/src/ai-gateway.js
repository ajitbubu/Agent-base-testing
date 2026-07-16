import { nanoid } from "nanoid";
import { AiProviderRegistry } from "./ai-providers.js";
import { AiPromptManager } from "./ai-prompts.js";
import { sanitizeAiInput, stableHash, estimateTokens, detectSecrets, detectPromptInjection } from "./ai-safety.js";
import { AuthorizationError, ValidationError } from "./errors.js";
import { validateAiOutput } from "./ai-validation.js";
import { trace, SpanStatusCode } from "@opentelemetry/api";

export const aiMetrics = { requests: 0, successes: 0, failures: 0, blocked: 0, redactions: 0, fallbacks: 0, circuitOpen: 0, latencyMs: 0, inputTokens: 0, outputTokens: 0, cost: 0, validationFailures: 0 };

const localTypes = new Set(["MOCK", "LOCAL", "PRIVATE", "OPENAI_COMPATIBLE"]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class AiGateway {
  constructor(client, { registry = new AiProviderRegistry(), audit, promptManager = new AiPromptManager(client), maxRetries = 2, credentialResolver, entitlementService, meteringService, regionRoutingService, featureFlagService } = {}) { Object.assign(this, { client, registry, audit, prompts: promptManager, maxRetries, credentialResolver, entitlementService, meteringService, regionRoutingService, featureFlagService }); }

  async policy(organizationId, projectId) {
    const rows = await this.client.aiPolicy.findMany({ where: { organizationId, enabled: true, OR: [{ projectId }, { projectId: null }] } });
    return rows.find((item) => item.projectId === projectId) || rows.find((item) => item.projectId === null) || null;
  }

  async usage(policy, context) {
    const start = new Date(); start.setUTCHours(0, 0, 0, 0); const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    const [daily, monthly, actor, project] = await Promise.all([
      this.client.aiUsageRecord.aggregate({ where: { organizationId: context.organizationId, createdAt: { gte: start } }, _sum: { inputTokens: true, outputTokens: true, actualCost: true } }),
      this.client.aiUsageRecord.aggregate({ where: { organizationId: context.organizationId, createdAt: { gte: month } }, _sum: { inputTokens: true, outputTokens: true, actualCost: true } }),
      this.client.aiUsageRecord.aggregate({ where: { organizationId: context.organizationId, actorId: context.actorId, createdAt: { gte: start } }, _sum: { inputTokens: true, outputTokens: true } }),
      this.client.aiUsageRecord.aggregate({ where: { organizationId: context.organizationId, projectId: context.projectId, createdAt: { gte: start } }, _sum: { inputTokens: true, outputTokens: true } })
    ]);
    const tokens = (value) => Number(value?._sum?.inputTokens || 0) + Number(value?._sum?.outputTokens || 0);
    if (Number(policy.dailyTokenQuota) > 0 && tokens(daily) >= policy.dailyTokenQuota) throw new AuthorizationError("Daily AI token quota exceeded");
    if (Number(policy.monthlyTokenQuota) > 0 && tokens(monthly) >= policy.monthlyTokenQuota) throw new AuthorizationError("Monthly AI token quota exceeded");
    if (Number(policy.perUserDailyTokenQuota) > 0 && tokens(actor) >= policy.perUserDailyTokenQuota) throw new AuthorizationError("User AI token quota exceeded");
    if (Number(policy.perProjectDailyTokenQuota) > 0 && tokens(project) >= policy.perProjectDailyTokenQuota) throw new AuthorizationError("Project AI token quota exceeded");
    if (Number(policy.dailyCostCeiling) > 0 && Number(daily?._sum?.actualCost || 0) >= Number(policy.dailyCostCeiling)) throw new AuthorizationError("Daily AI cost ceiling exceeded");
    if (Number(policy.monthlyCostCeiling) > 0 && Number(monthly?._sum?.actualCost || 0) >= Number(policy.monthlyCostCeiling)) throw new AuthorizationError("Monthly AI cost ceiling exceeded");
    return { monthlyTokens: tokens(monthly), monthlyCost: Number(monthly?._sum?.actualCost || 0) };
  }

  async routes(policy, organizationId, capability) {
    const providers = await this.client.aiProviderConfig.findMany({ where: { enabled: true, OR: [{ organizationId }, { organizationId: null }] }, orderBy: { priority: "desc" } });
    const allowedProviders = providers.filter((provider) => (!policy.approvedProviders.length || policy.approvedProviders.includes(provider.id)) && provider.circuitState !== "OPEN" && (policy.externalAiEnabled || localTypes.has(provider.type)) && (!policy.requiredRegions.length || policy.requiredRegions.includes(provider.region)));
    const routes = [];
    for (const provider of allowedProviders) {
      const models = await this.client.aiModelConfig.findMany({ where: { providerId: provider.id, enabled: true, capabilities: { has: capability }, OR: [{ organizationId }, { organizationId: null }] } });
      for (const model of models) if ((!policy.approvedModels.length || policy.approvedModels.includes(model.id)) && (!policy.privateModelOnly || model.privateModel) && (provider.type === "MOCK" || model.metadata?.evaluationStatus === "PASSED")) routes.push({ provider, model });
    }
    if (!routes.length) throw new AuthorizationError("No policy-approved healthy AI model route is available");
    return routes;
  }

  async execute(request) {
    const span = trace.getTracer("aqp.ai").startSpan("ai.gateway.request", { attributes: { "aqp.ai.use_case": request.useCase, "aqp.organization.id": request.organizationId, "aqp.project.id": request.projectId || "" } });
    try { const result = await this._execute(request); span.setAttributes({ "aqp.ai.provider.id": result.route.providerId, "aqp.ai.model.id": result.route.modelId, "aqp.ai.input_tokens": result.usage?.inputTokens || 0, "aqp.ai.output_tokens": result.usage?.outputTokens || 0 }); span.setStatus({ code: SpanStatusCode.OK }); return result; }
    catch (error) { span.recordException(error); span.setStatus({ code: SpanStatusCode.ERROR, message: error.code || error.name }); await this.audit?.record({ organizationId: request.organizationId, projectId: request.projectId || null, actorUserId: request.actorType === "service" ? null : request.actorId, actorType: request.actorType || "user", category: "AI", action: error.status === 400 || error.status === 403 ? "ai.request.denied" : "ai.request.failed", resourceType: "ai_request", resourceId: "not-created", result: "FAILED", reason: error.code || error.name, metadata: { useCase: request.useCase } }).catch(() => {}); throw error; }
    finally { span.end(); }
  }

  async _execute({ organizationId, projectId = null, actorId, actorType = "user", useCase, input, capability = "structured_output", retrieved = [] }) {
    aiMetrics.requests += 1; const started = Date.now(); const policy = await this.policy(organizationId, projectId);
    if (!policy) { aiMetrics.blocked += 1; throw new AuthorizationError("AI is disabled until an organization policy is configured"); }
    if (this.entitlementService) await this.entitlementService.assertEnabled("ai.enabled");
    if (policy.externalAiEnabled && this.featureFlagService) await this.featureFlagService.assertEnabled("external-ai.enabled", { organizationId, projectId, subjectId: actorId });
    const regionalRoute = this.regionRoutingService ? await this.regionRoutingService.select({ organizationId, projectId, requestedRegion: policy.requiredRegions[0], ai: true }) : null;
    const safe = sanitizeAiInput(input, { prohibitedFields: ["resolvedSecrets", "accessToken", "sessionToken", "password", "credentials"] }); aiMetrics.redactions += safe.redactionStats.total;
    const requestId = nanoid(); const prompt = await this.prompts.active(useCase); const rendered = this.prompts.render(prompt.version, safe.value, retrieved); const estimatedInputTokens = estimateTokens(rendered.system) + estimateTokens(rendered.prompt);
    if (safe.blocked) {
      aiMetrics.blocked += 1;
      await this.client.aiRequest.create({ data: { id: requestId, organizationId, projectId, actorType, actorId, useCase, promptTemplateId: prompt.template.id, promptVersionId: prompt.version.id, promptHash: stableHash(rendered), status: "BLOCKED", classificationSummary: { findings: safe.findings }, redactionStats: safe.redactionStats, policyDecision: "DENY_SAFETY", estimatedInputTokens, errorCode: "AI_SAFETY_BLOCKED", completedAt: new Date() } });
      throw new AuthorizationError("AI request was blocked by the prompt and data safety policy");
    }
    if (estimatedInputTokens > policy.maxPromptTokens) throw new ValidationError("AI prompt exceeds the tenant token limit");
    const currentUsage = await this.usage(policy, { organizationId, projectId, actorId }); if (this.entitlementService) await this.entitlementService.assertLimit("ai.tokens.monthly", currentUsage.monthlyTokens, estimatedInputTokens + Number(policy.maxCompletionTokens || 0)); const routes = await this.routes(policy, organizationId, capability);
    let lastError;
    for (let routeIndex = 0; routeIndex < routes.length; routeIndex += 1) {
      const route = routes[routeIndex]; const provider = await this.registry.create(route.provider, { credentialResolver: this.credentialResolver }); const estimatedCost = provider.estimateCost({ inputTokens: estimatedInputTokens, outputTokens: policy.maxCompletionTokens, model: route.model });
      if (routeIndex === 0) await this.client.aiRequest.create({ data: { id: requestId, organizationId, projectId, actorType, actorId, useCase, providerId: route.provider.id, modelId: route.model.id, promptTemplateId: prompt.template.id, promptVersionId: prompt.version.id, promptHash: stableHash(rendered), status: "RUNNING", classificationSummary: { allowed: policy.allowedClassifications }, redactionStats: safe.redactionStats, policyDecision: "ALLOW", estimatedInputTokens, estimatedOutputTokens: policy.maxCompletionTokens, estimatedCost } });
      for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
        try {
          const result = await provider.generateStructuredOutput({ model: route.model.model, useCase, input: safe.value, ...rendered, maxOutputTokens: policy.maxCompletionTokens });
          const outputFindings = [...detectSecrets(result.output), ...detectPromptInjection(result.output).findings];
          if (outputFindings.length) throw Object.assign(new Error("AI provider output was blocked by the data-safety policy"), { code: "AI_OUTPUT_BLOCKED", retryable: false });
          const outputValidation = validateAiOutput(useCase, result.output); if (!outputValidation.valid) throw Object.assign(new ValidationError("AI provider returned invalid structured output", outputValidation.errors), { code: "AI_OUTPUT_SCHEMA_INVALID", retryable: false });
          const latencyMs = Date.now() - started; const actualCost = provider.estimateCost({ ...result.usage, model: route.model }); const responseHash = stableHash(result.output); const retain = policy.responseRetentionDays > 0;
          await this.client.$transaction([
            this.client.aiResponse.create({ data: { id: nanoid(), requestId, organizationId, content: retain ? result.output : undefined, responseHash, modelVersion: result.modelVersion, inputTokens: result.usage?.inputTokens || 0, outputTokens: result.usage?.outputTokens || 0, latencyMs, actualCost, validationStatus: "STRUCTURE_VALID", safetyFindings: [], retained: retain } }),
            this.client.aiUsageRecord.create({ data: { organizationId, projectId, actorId, requestId, providerId: route.provider.id, modelId: route.model.id, useCase, inputTokens: result.usage?.inputTokens || 0, outputTokens: result.usage?.outputTokens || 0, estimatedCost, actualCost, region: route.provider.region } }),
            this.client.aiRequest.update({ where: { id: requestId }, data: { providerId: route.provider.id, modelId: route.model.id, status: "SUCCEEDED", retryCount: attempt, fallbackUsed: routeIndex > 0, completedAt: new Date() } }),
            this.client.aiProviderConfig.update({ where: { id: route.provider.id }, data: { failureCount: 0, circuitState: "CLOSED", lastHealthStatus: "HEALTHY", lastHealthAt: new Date() } })
          ]);
          Object.assign(aiMetrics, { successes: aiMetrics.successes + 1, latencyMs: aiMetrics.latencyMs + latencyMs, inputTokens: aiMetrics.inputTokens + (result.usage?.inputTokens || 0), outputTokens: aiMetrics.outputTokens + (result.usage?.outputTokens || 0), cost: aiMetrics.cost + actualCost, fallbacks: aiMetrics.fallbacks + (routeIndex > 0 ? 1 : 0) });
          await this.audit?.record({ organizationId, actorUserId: actorType === "user" ? actorId : null, actorType, category: "AI", action: "ai.request.completed", resourceType: "ai_request", resourceId: requestId, metadata: { useCase, providerId: route.provider.id, modelId: route.model.id, promptVersionId: prompt.version.id, policyDecision: "ALLOW", inputTokens: result.usage?.inputTokens, outputTokens: result.usage?.outputTokens, responseHash } });
          if (this.meteringService) await Promise.all([this.meteringService.record({ meterKey: "ai-tokens", idempotencyKey: requestId, quantity: Number(result.usage?.inputTokens || 0) + Number(result.usage?.outputTokens || 0), projectId, source: "ai.request.completed", dimensions: { providerId: route.provider.id, modelId: route.model.id, regionId: regionalRoute?.regionId || route.provider.region } }), this.meteringService.record({ meterKey: "ai-cost", idempotencyKey: requestId, quantity: Math.round(Number(actualCost) * 1000000), projectId, source: "ai.request.completed", dimensions: { providerId: route.provider.id, modelId: route.model.id } })]);
          return { requestId, output: result.output, policy, route: { providerId: route.provider.id, modelId: route.model.id, region: route.provider.region }, usage: result.usage };
        } catch (error) { lastError = error; if (!error.retryable || attempt === this.maxRetries) break; await sleep(50 * (2 ** attempt)); }
      }
      const failures = route.provider.failureCount + 1; const opened = failures >= 3;
      await this.client.aiProviderConfig.update({ where: { id: route.provider.id }, data: { failureCount: failures, circuitState: opened ? "OPEN" : "CLOSED", circuitOpenedAt: opened ? new Date() : null, lastHealthStatus: "UNHEALTHY", lastHealthAt: new Date() } });
      if (opened) aiMetrics.circuitOpen += 1; if (!policy.fallbackAllowed) break;
    }
    aiMetrics.failures += 1; await this.client.aiRequest.update({ where: { id: requestId }, data: { status: "FAILED", errorCode: lastError?.code || "PROVIDER_FAILURE", completedAt: new Date() } }).catch(() => {});
    throw lastError || new Error("AI provider failed");
  }
}
