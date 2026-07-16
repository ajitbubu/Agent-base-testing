# ADR-019: Human review before publication

Status: Accepted

Generated tests are candidates, never executable artifacts. Deterministic validation precedes `PENDING_REVIEW`; authorized humans approve, reject, revise, and separately publish. High-risk output requires elevated organization approval. Publication creates an immutable normal test version and never starts execution. This intentionally favors safety and accountability over autonomous throughput.
