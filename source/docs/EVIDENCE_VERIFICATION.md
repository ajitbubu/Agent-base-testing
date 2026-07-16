# Evidence verification guide

Use `POST /api/evidence/{bundleId}/verify` for an authorized online check. A verified response means the stored canonical manifest matches its bundle digest, every stored artifact matches its SHA-256 entry, and the configured signing key verifies the optional HMAC signature.

For an exported bundle, canonicalize the manifest by recursively sorting object keys, hash it with SHA-256, compare `bundleDigest`, hash each artifact, and verify the HMAC using the key identified by `signingKeyId`. A missing signature is reported as `null`, not as cryptographic verification. A changed artifact, digest, manifest, or signature fails verification.

Verification proves integrity relative to the signing key and timestamp metadata. It does not prove the underlying test was correct or provide regulatory certification.
