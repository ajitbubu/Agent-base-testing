# API Quality Platform

An implementation-ready product repository for an AI-native API quality engineering platform.

## What is included

- Volumes 1-6 as version-controlled Markdown documents
- Editable Mermaid architecture and product-flow diagrams
- Technical PRD, NFRs, data model, API design, AI architecture, security, DevOps, and engineering standards
- Runnable starter application in `source/`
- Detailed installation, operating, development, and Codex continuation guides
- Roadmap, delivery backlog, ADRs, and production-readiness checklist

## Start here

1. Read `docs/01-product-vision/volume-1-product-vision.md`.
2. Review `docs/02-prd/volume-2-technical-prd.md`.
3. Open Mermaid files in `diagrams/` using Mermaid Live Editor, VS Code, GitHub, or compatible documentation tools.
4. Run the application using `GETTING_STARTED.md`.
5. Use `CODEX_IMPLEMENTATION_GUIDE.md` to continue implementation safely in Codex.

## Repository status

The source application now includes Milestones 2–8: OIDC/development authentication, tenant-isolated RBAC, durable asynchronous execution, isolated/customer-hosted runners, secret/audit/retention controls, governed AI quality intelligence, a versioned multi-engine quality layer, and the production-administration plane for regional policy, SLOs, entitlements, metering, billing integration, support access, incidents, backups, releases, licensing, onboarding, and offboarding.

Start with `source/docs/PRODUCTION_ARCHITECTURE.md`, then use `source/docs/MULTI_REGION_DR.md`, `source/docs/ADMIN_BILLING_OPERATIONS.md`, `source/docs/SLO_CAPACITY_COST.md`, `source/docs/INCIDENT_RELEASE_OPERATIONS.md`, and `source/docs/ONBOARDING_OFFBOARDING.md`. Production launch still requires environment-specific identity, billing, secret, signing, storage, traffic, telemetry, backup, WAF/DDoS, and on-call integrations plus independent security and recovery evidence. The repository makes no certification or contractual SLA claim.
