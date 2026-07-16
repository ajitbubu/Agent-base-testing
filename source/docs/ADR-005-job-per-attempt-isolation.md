# ADR-005: Kubernetes Job per execution attempt

Status: Accepted

Each execution attempt receives one Kubernetes Job. Kubernetes retries are disabled (`backoffLimit: 0`); the durable controller owns attempts, exponential backoff, cancellation, timeout, and dead-lettering. Jobs run non-root with a read-only root filesystem, RuntimeDefault seccomp, no privilege escalation, no host namespaces or hostPath, all capabilities dropped, bounded resources, a memory-backed `/tmp`, and TTL cleanup. Production rejects mutable worker image references.

Local development uses the same signed envelope through a hardened one-shot Docker container. Customer-hosted runners use outbound polling and launch isolation within the customer boundary.
