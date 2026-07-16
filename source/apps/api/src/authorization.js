import { AuthorizationError, NotFoundError } from "./errors.js";

export const Permissions = Object.freeze({
  ORG_READ: "organization:read", ORG_ADMIN: "organization:admin", PROJECT_READ: "project:read",
  PROJECT_ADMIN: "project:admin", API_READ: "api-definition:read", API_WRITE: "api-definition:write",
  TEST_READ: "test:read", TEST_WRITE: "test:write", RUN_READ: "run:read", RUN_EXECUTE: "run:execute",
  AUDIT_READ: "audit:read", TOKEN_MANAGE: "service-token:manage", RUNNER_READ: "runner:read",
  RUNNER_MANAGE: "runner:manage", POOL_READ: "execution-pool:read", POOL_MANAGE: "execution-pool:manage", POOL_ASSIGN: "execution-pool:assign",
  SECRET_METADATA_READ: "secret:metadata:read", SECRET_CREATE: "secret:create", SECRET_UPDATE: "secret:update",
  SECRET_USE: "secret:use", SECRET_ROTATE: "secret:rotate", SECRET_REVOKE: "secret:revoke",
  SECRET_ACCESS_HISTORY: "secret:access-history:read", SECRET_DELETE: "secret:delete",
  AUDIT_VERIFY: "audit:verify", AUDIT_EXPORT: "audit:export", EVIDENCE_READ: "evidence:read",
  EVIDENCE_GENERATE: "evidence:generate", EVIDENCE_DOWNLOAD: "evidence:download",
  RETENTION_READ: "retention:read", RETENTION_MANAGE: "retention:manage", LEGAL_HOLD_MANAGE: "legal-hold:manage",
  COMPLIANCE_READ: "compliance:read", COMPLIANCE_REPORT: "compliance:report", CLASSIFICATION_MANAGE: "classification:manage",
  AI_PROVIDER_MANAGE: "ai:provider:manage", AI_POLICY_MANAGE: "ai:policy:manage", AI_GENERATE: "ai:generate",
  AI_REVIEW: "ai:review", AI_ELEVATED_APPROVE: "ai:elevated-approve", AI_PUBLISH: "ai:publish",
  AI_RECOMMENDATION_READ: "ai:recommendation:read", AI_ANALYZE: "ai:analyze", AI_USAGE_READ: "ai:usage:read",
  AI_EVALUATE: "ai:evaluate", RAG_MANAGE: "ai:retrieval:manage",
  ENGINE_READ: "engine:read", ENGINE_MANAGE: "engine:manage", ENGINE_APPROVE: "engine:approve",
  CONTRACT_READ: "contract:read", CONTRACT_WRITE: "contract:write", CONTRACT_VERIFY: "contract:verify",
  SECURITY_SCAN: "security:scan", SECURITY_FINDING_READ: "security:finding:read", SECURITY_TRIAGE: "security:finding:triage", SECURITY_RISK_ACCEPT: "security:risk:accept",
  PERFORMANCE_READ: "performance:read", PERFORMANCE_WRITE: "performance:write", PERFORMANCE_EXECUTE: "performance:execute", PERFORMANCE_BASELINE: "performance:baseline",
  GRAPHQL_READ: "graphql:read", GRAPHQL_WRITE: "graphql:write", MESSAGING_READ: "messaging:read", MESSAGING_WRITE: "messaging:write", MESSAGING_EXECUTE: "messaging:execute",
  DATABASE_READ: "database:read", DATABASE_WRITE: "database:write", DATABASE_VALIDATE: "database:validate", DATABASE_CUSTOM_SQL: "database:custom-sql",
  QUALITY_GATE_READ: "quality-gate:read", QUALITY_GATE_MANAGE: "quality-gate:manage", QUALITY_GATE_EVALUATE: "quality-gate:evaluate",
  PLUGIN_READ: "plugin:read", PLUGIN_MANAGE: "plugin:manage", PLUGIN_APPROVE: "plugin:approve",
  REGION_POLICY_READ: "region-policy:read", REGION_POLICY_MANAGE: "region-policy:manage", SUBSCRIPTION_READ: "subscription:read",
  SUBSCRIPTION_MANAGE: "subscription:manage", USAGE_READ: "usage:read", ONBOARDING_MANAGE: "onboarding:manage",
  OFFBOARDING_REQUEST: "offboarding:request", SUPPORT_ACCESS_APPROVE: "support-access:approve"
});

const P = Permissions;
const read = [P.ORG_READ, P.PROJECT_READ, P.API_READ, P.TEST_READ, P.RUN_READ, P.RUNNER_READ, P.POOL_READ, P.SECRET_METADATA_READ, P.EVIDENCE_READ, P.RETENTION_READ, P.COMPLIANCE_READ, P.AI_RECOMMENDATION_READ, P.ENGINE_READ, P.CONTRACT_READ, P.SECURITY_FINDING_READ, P.PERFORMANCE_READ, P.GRAPHQL_READ, P.MESSAGING_READ, P.DATABASE_READ, P.QUALITY_GATE_READ, P.PLUGIN_READ];
const secretAdmin = [P.SECRET_CREATE, P.SECRET_UPDATE, P.SECRET_USE, P.SECRET_ROTATE, P.SECRET_REVOKE, P.SECRET_ACCESS_HISTORY, P.SECRET_DELETE];
export const ROLE_PERMISSIONS = Object.freeze({
  OWNER: Object.values(P),
  ADMINISTRATOR: [...Object.values(P).filter((permission) => ![P.SUBSCRIPTION_MANAGE, P.OFFBOARDING_REQUEST, P.SUPPORT_ACCESS_APPROVE].includes(permission)), P.REGION_POLICY_READ, P.REGION_POLICY_MANAGE, P.ONBOARDING_MANAGE],
  PROJECT_ADMINISTRATOR: [...read, P.PROJECT_ADMIN, P.API_WRITE, P.TEST_WRITE, P.RUN_EXECUTE, P.POOL_ASSIGN, ...secretAdmin, P.EVIDENCE_GENERATE, P.EVIDENCE_DOWNLOAD, P.RETENTION_MANAGE, P.COMPLIANCE_REPORT, P.CLASSIFICATION_MANAGE, P.AI_POLICY_MANAGE, P.AI_GENERATE, P.AI_REVIEW, P.AI_PUBLISH, P.AI_ANALYZE, P.AI_EVALUATE, P.RAG_MANAGE, P.ENGINE_MANAGE, P.CONTRACT_WRITE, P.CONTRACT_VERIFY, P.SECURITY_SCAN, P.SECURITY_TRIAGE, P.SECURITY_RISK_ACCEPT, P.PERFORMANCE_WRITE, P.PERFORMANCE_EXECUTE, P.PERFORMANCE_BASELINE, P.GRAPHQL_WRITE, P.MESSAGING_WRITE, P.MESSAGING_EXECUTE, P.DATABASE_WRITE, P.DATABASE_VALIDATE, P.QUALITY_GATE_MANAGE, P.QUALITY_GATE_EVALUATE, P.PLUGIN_MANAGE],
  TEST_ARCHITECT: [...read, P.API_WRITE, P.TEST_WRITE, P.RUN_EXECUTE, P.SECRET_USE, P.EVIDENCE_GENERATE, P.AI_GENERATE, P.AI_REVIEW, P.AI_PUBLISH, P.AI_ANALYZE, P.CONTRACT_WRITE, P.CONTRACT_VERIFY, P.SECURITY_SCAN, P.SECURITY_TRIAGE, P.PERFORMANCE_WRITE, P.PERFORMANCE_EXECUTE, P.PERFORMANCE_BASELINE, P.GRAPHQL_WRITE, P.MESSAGING_WRITE, P.MESSAGING_EXECUTE, P.DATABASE_WRITE, P.DATABASE_VALIDATE, P.QUALITY_GATE_MANAGE, P.QUALITY_GATE_EVALUATE],
  TEST_ENGINEER: [...read, P.TEST_WRITE, P.RUN_EXECUTE, P.SECRET_USE, P.AI_GENERATE, P.AI_ANALYZE, P.CONTRACT_VERIFY, P.SECURITY_SCAN, P.SECURITY_TRIAGE, P.PERFORMANCE_EXECUTE, P.MESSAGING_EXECUTE, P.DATABASE_VALIDATE, P.QUALITY_GATE_EVALUATE],
  DEVELOPER: [...read, P.RUN_EXECUTE],
  VIEWER: read,
  AUDITOR: [...read, P.AUDIT_READ, P.AUDIT_VERIFY, P.AUDIT_EXPORT, P.SECRET_ACCESS_HISTORY, P.EVIDENCE_DOWNLOAD, P.AI_USAGE_READ, P.REGION_POLICY_READ, P.SUBSCRIPTION_READ, P.USAGE_READ],
  CICD_SERVICE_ACCOUNT: [P.PROJECT_READ, P.API_READ, P.TEST_READ, P.RUN_READ, P.RUN_EXECUTE, P.SECRET_USE, P.CONTRACT_READ, P.CONTRACT_VERIFY, P.SECURITY_SCAN, P.SECURITY_FINDING_READ, P.PERFORMANCE_READ, P.PERFORMANCE_EXECUTE, P.QUALITY_GATE_READ, P.QUALITY_GATE_EVALUATE]
});

const projectRoleName = (role) => role === "ADMINISTRATOR" ? "PROJECT_ADMINISTRATOR" : role;

export function effectivePermissions(context, projectId) {
  const roles = [];
  if (context.organizationRole) roles.push(context.organizationRole);
  const assignment = context.projectRoles?.find((item) => item.projectId === projectId);
  if (assignment) roles.push(projectRoleName(assignment.role));
  if (context.kind === "service") roles.push("CICD_SERVICE_ACCOUNT");
  return new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role] || []));
}

export function requirePermission(context, permission, projectId) {
  if (!effectivePermissions(context, projectId).has(permission)) throw new AuthorizationError();
}

export async function requireProject(repository, context, projectId, permission) {
  const project = await repository.getProject(projectId);
  if (!project) throw new NotFoundError("Project");
  if (context.projectId && context.projectId !== projectId) throw new NotFoundError("Project");
  requirePermission(context, permission, projectId);
  return project;
}
