# ADR-011: Append-only audit design

Status: Accepted

Security-relevant actions produce organization-scoped append-only events with actor, request, resource, result, policy decision, hashes, and masked metadata. APIs expose no update or delete operation. Audit retention is an explicit exception to automatic deletion. Database privilege separation and external archives are required because application-level append-only semantics cannot stop a privileged database administrator.
