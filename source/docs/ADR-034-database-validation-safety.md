# ADR-034: Read-only database validation

Status: Accepted

PostgreSQL is the initial target. Normal users execute approved parameterized SELECT templates. Validation rejects mutation keywords, comments, multiple statements, delay primitives, cross-database helpers, and system schemas. Runtime adapters must also use a read-only transaction, statement timeout, and row cap.

Custom SQL is separately permissioned and globally disabled. Credentials remain secret references.
