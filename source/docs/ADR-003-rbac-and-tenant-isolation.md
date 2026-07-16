# ADR-003: RBAC and tenant isolation

Status: Accepted

## Decision

Organization memberships and project role assignments are persisted independently. Effective permissions are the union of applicable roles inside the authenticated organization. All actions are denied unless explicitly granted. Organization-scoped repository instances require a tenant ID derived from verified authentication, and every resource query joins or filters through that tenant. Project-scoped service accounts cannot escape their assigned project.

Cross-tenant resource lookups return 404. Permission failures on visible in-tenant resources return 403. Controllers invoke service authorization, while repositories independently preserve tenant predicates to prevent bypass through internal callers.

## Role-permission matrix

| Role | Org admin | Project admin | Read APIs/tests/runs | Write APIs | Write tests | Execute | Audit | Tokens |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Organization Owner | yes | yes | yes | yes | yes | yes | yes | yes |
| Organization Administrator | yes | yes | yes | yes | yes | yes | yes | yes |
| Project Administrator | no | yes | yes | yes | yes | yes | no | no |
| Test Architect | no | no | yes | yes | yes | yes | no | no |
| Test Engineer | no | no | yes | no | yes | yes | no | no |
| Developer | no | no | yes | no | no | yes | no | no |
| Viewer | no | no | yes | no | no | no | no | no |
| Auditor | no | no | yes | no | no | no | yes | no |
| CI/CD Service Account | no | no | yes | no | no | yes | no | no |
