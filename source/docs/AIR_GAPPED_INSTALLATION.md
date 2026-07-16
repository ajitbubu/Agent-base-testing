# Air-gapped installation

Mirror controller, worker, runner, Redis, PostgreSQL, and optional observability images into the private registry by digest. Transfer SBOMs, signatures, provenance, Helm packages, and vulnerability reports through the approved media process. Configure private DNS, registry trust roots, internal control-plane/artifact addresses, and explicit CIDR policies. Disable auto-update and public registries. Preload images on isolated nodes if the registry is intermittently available.

Runner registration may use a token generated before transfer, provided it remains within its one-hour lifetime; otherwise expose a narrowly approved outbound TLS route to registration. Runner operation requires only outbound access to the private control plane, artifact store, secret provider, DNS if enabled, and explicitly approved targets. No wildcard fallback is permitted.
