# Execution sandbox threat model

Execution definitions and target responses are untrusted. Jobs run under Kubernetes Restricted controls with no host namespaces, hostPath, privilege, Linux capabilities, writable root, or automatic service-account token. CPU, memory, ephemeral storage, deadline, quota, and TTL constrain denial of service. Default-deny ingress/egress limits SSRF and exfiltration; approved destinations are snapshot-bound.

Worker images must be digest-pinned, vulnerability scanned, SBOM-producing, signed, and admission-verified. Secret material uses references and memory-backed delivery. Results and artifacts are redacted, size-limited, SHA-256 verified, tenant-checked, and stored as metadata pointing to approved storage.

Residual risks include kernel/container-runtime vulnerabilities, malicious approved targets, DNS rebinding where DNS is enabled, CNI enforcement gaps, artifact parser issues, and image-pull failures. Production requires patched nodes, a supported enforcing CNI, admission policies, sandboxed runtimes where warranted, and alerting.
