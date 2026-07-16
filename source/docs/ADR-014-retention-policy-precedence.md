# ADR-014: Retention-policy precedence

Status: Accepted

The deterministic order is active hold, explicit resource assignment, project policy, organization policy, then retain-by-default. Higher priority breaks ties within a scope. This favors preservation and tenant intent over implicit deletion. Evaluation is separate from durable deletion jobs, allowing review, retry, provider lifecycle coordination, and deletion certificates.
