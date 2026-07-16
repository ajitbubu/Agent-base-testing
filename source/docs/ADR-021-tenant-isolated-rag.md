# ADR-021: Tenant-isolated retrieval

Status: Accepted

Retrieval documents and chunks duplicate trusted organization/project scope and classification. Queries filter organization, project, active lifecycle, and allowed classifications before similarity ranking. Retrieved content is delimited as untrusted data. Tenant identifiers from user content or providers are ignored. This duplicates scope metadata deliberately to make accidental unscoped retrieval harder.
