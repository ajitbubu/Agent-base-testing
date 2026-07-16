# Worker image supply-chain controls

1. Build from a pinned minimal base image as non-root UID 10001.
2. Generate an SPDX or CycloneDX SBOM.
3. Run dependency and image vulnerability scans; block critical/high findings according to the release exception policy.
4. Produce provenance attestations and sign the digest with Sigstore Cosign or the organization signing service.
5. Publish by immutable digest, never a mutable production tag.
6. Configure admission verification with Kyverno, Gatekeeper, or the registry policy engine.
7. Record the digest in every execution snapshot and retain it with results.
8. Rebuild regularly for base-image security updates; customer runners may opt into controlled auto-update but never bypass compatibility checks.

Example release checks: `npm audit --omit=dev`, `trivy image --exit-code 1 IMAGE@sha256:...`, `cosign verify IMAGE@sha256:...`, and `syft IMAGE@sha256:... -o cyclonedx-json`.
