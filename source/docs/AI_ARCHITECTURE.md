# AI Quality Architecture

Milestone 6 adds AI assistance without changing the control-plane, execution-controller, worker, PostgreSQL, authentication, or tenant-isolation boundaries. AI is an advisory control-plane capability. It cannot execute tests, resolve secrets, alter authorization, or publish without a separate human-authorized transition.

## Trust boundary

Every model request crosses `AiGateway`, the only provider boundary. Product services submit a trusted tenant context from verified authentication plus use-case input. The gateway resolves organization/project policy, masks and minimizes input, detects prompt injection and secret material, checks classification and quotas, selects an approved healthy route, loads an evaluated prompt version, records hashes and usage, invokes the provider interface, and persists value-free audit metadata. A missing policy, unavailable route, exceeded quota, unsafe input, open circuit, or invalid output denies the request.

Supported adapters are mock, OpenAI, Azure OpenAI, Anthropic, private OpenAI-compatible, and local inference. Credentials are secret references resolved at invocation time; provider configuration and responses never expose them. The seeded mock is deterministic, local, and marked non-external. External AI is disabled by default.

## Durable generation and review

`POST /api/ai/test-generations` writes `ai_generation_jobs` and returns `202`. The execution controller claims queued generation work from PostgreSQL. Valid output is checked against the platform test schema, operation constraints, supported assertions, prohibited hosts, and destructive-operation policy. Invalid candidates are discarded. Valid candidates are immutable versions in `PENDING_REVIEW`.

Review transitions are `DRAFT -> PENDING_REVIEW -> APPROVED|REJECTED|REVISED`, `REVISED -> PENDING_REVIEW`, `APPROVED -> PUBLISHED`, and any nonterminal review state may be archived where documented. Publishing creates an ordinary immutable test version. It does not enqueue a run. High-risk candidates require `ai:elevated-approve` in addition to review/publish permission.

## Retrieval and intelligence

Retrieval documents carry organization, project, version, classification, lifecycle status, and content hash. Tenant/project/status/classification predicates are applied before pgvector similarity. Retrieved text is delimited as untrusted data. A JSON embedding fallback supports tests and installations without vector search, while Docker Compose enables pgvector by default. Deletion removes chunks before marking the document deleted.

Coverage scores are deterministic weighted measurements. Schema impact begins with structural diff. AI failure classification and root-cause hypotheses keep evidence references, confidence, assumptions, and recommended actions separate. No recommendation is represented as fact.

## Data flow

```text
verified identity -> RBAC -> tenant service -> AI gateway -> policy/safety/quota
                                              -> prompt version + tenant RAG
                                              -> approved provider adapter
                                              -> structured validation
                                              -> review queue -> explicit publish
```

See diagrams 19–21 for request, review, and retrieval flows.
