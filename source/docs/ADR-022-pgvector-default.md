# ADR-022: pgvector as the initial vector store

Status: Accepted

PostgreSQL with pgvector is the default because tenant metadata, lifecycle state, transactions, and vector search remain in the existing data boundary. A `TenantVectorStore` interface and JSON-vector fallback keep external vector services and portable tests possible. An external store must demonstrate equivalent pre-retrieval tenant/classification enforcement before adoption.
