import { nanoid } from "nanoid";
import { NotFoundError, ValidationError } from "./errors.js";

export const COMPLIANCE_DISCLAIMER = "Control mappings and reports are evidence aids only. They do not certify compliance or constitute legal advice.";
export const REPORT_TYPES = Object.freeze(["user_access", "role_changes", "secret_access", "test_execution_history", "api_security_testing", "data_masking_validation", "retention_operations", "runner_registration", "policy_violations", "audit_integrity", "evidence_bundle_integrity"]);

export class ComplianceService {
  constructor(client, { organizationId, authContext, audit } = {}) { Object.assign(this, { client, organizationId, authContext, audit }); }
  actorId() { return this.authContext.kind === "service" ? this.authContext.serviceAccountId || this.authContext.subjectId : this.authContext.userId || this.authContext.subjectId; }
  async frameworks() { return this.client.complianceFramework.findMany({ where: { enabled: true }, orderBy: { name: "asc" } }); }
  async controls(frameworkId) { if (!await this.client.complianceFramework.findFirst({ where: { id: frameworkId, enabled: true } })) throw new NotFoundError("Compliance framework"); return this.client.complianceControl.findMany({ where: { frameworkId }, orderBy: { externalId: "asc" } }); }
  async mappings(frameworkId) { return this.client.controlMapping.findMany({ where: frameworkId ? { controlId: { startsWith: `${frameworkId}:` } } : {}, orderBy: { controlId: "asc" } }); }
  async generate(input) {
    if (!REPORT_TYPES.includes(input.reportType)) throw new ValidationError("Unsupported compliance report type");
    const framework = await this.client.complianceFramework.findFirst({ where: { id: input.frameworkId, enabled: true } }); if (!framework) throw new NotFoundError("Compliance framework");
    if (input.projectId && !await this.client.project.findFirst({ where: { id: input.projectId, organizationId: this.organizationId } })) throw new NotFoundError("Project");
    const periodStart = new Date(input.periodStart); const periodEnd = new Date(input.periodEnd);
    if (!Number.isFinite(periodStart.getTime()) || !Number.isFinite(periodEnd.getTime()) || periodStart >= periodEnd) throw new ValidationError("A valid report period is required");
    const where = { organizationId: this.organizationId, createdAt: { gte: periodStart, lte: periodEnd }, ...(input.projectId ? { projectId: input.projectId } : {}) };
    const auditEvents = await this.client.auditEvent.findMany({ where, orderBy: { createdAt: "asc" }, take: 10000 });
    const controls = await this.controls(framework.id); const mappings = await this.mappings(framework.id);
    const content = { title: `${framework.name} evidence report`, reportType: input.reportType, framework: { id: framework.id, name: framework.name, version: framework.version }, period: { start: periodStart.toISOString(), end: periodEnd.toISOString() }, summary: { auditEventCount: auditEvents.length, mappedControls: controls.length }, controls: controls.map((control) => ({ externalId: control.externalId, title: control.title, mappings: mappings.filter((mapping) => mapping.controlId === control.id).map((mapping) => ({ capability: mapping.capability, evidenceType: mapping.evidenceType, status: mapping.status })) })), disclaimer: COMPLIANCE_DISCLAIMER };
    const evidenceRefs = auditEvents.slice(0, 1000).map((event) => ({ type: "audit_event", id: event.id.toString(), integrityHash: event.integrityHash }));
    const report = await this.client.complianceReport.create({ data: { id: nanoid(), organizationId: this.organizationId, projectId: input.projectId || null, frameworkId: framework.id, reportType: input.reportType, periodStart, periodEnd, content, evidenceRefs, generatedBy: this.actorId() } });
    await this.audit?.record({ organizationId: this.organizationId, projectId: input.projectId, actorUserId: this.authContext.kind === "user" ? this.authContext.userId || this.authContext.subjectId : null, actorType: this.authContext.kind, category: "COMPLIANCE", action: "COMPLIANCE_REPORT_GENERATED", resourceType: "compliance_report", resourceId: report.id, metadata: { frameworkId: framework.id, reportType: input.reportType } });
    return report;
  }
  async report(id) { const report = await this.client.complianceReport.findFirst({ where: { id, organizationId: this.organizationId } }); if (!report) throw new NotFoundError("Compliance report"); return report; }
}
