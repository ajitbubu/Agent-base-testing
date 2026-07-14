# Threat Model

Primary threats: SSRF through target URLs, malicious scripts, credential leakage, cross-tenant access, oversized responses, denial of service, queue poisoning, artifact tampering, prompt injection, and supply-chain compromise.

Required controls: URL allow/deny policies, network isolation, safe expression language, no arbitrary host execution, bounded payloads/timeouts, signed messages, tenant authorization, evidence checksums, image signing, SBOM, secret masking, and security regression tests.
