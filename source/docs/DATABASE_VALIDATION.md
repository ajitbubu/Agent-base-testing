# Database validation guide

PostgreSQL validation uses stored read-only connections and parameterized SELECT templates. Static checks reject writes, DDL, multiple statements, comments, delay/cross-database functions, and system schemas. Runtime adapters enforce read-only transactions, timeout, row cap, masking, and scoped connection lookup. Custom SQL remains globally disabled.
