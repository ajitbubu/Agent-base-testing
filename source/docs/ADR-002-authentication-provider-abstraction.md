# ADR-002: Authentication provider abstraction

Status: Accepted

## Decision

The control plane accepts bearer credentials through an `IdentityProvider.verify(token)` interface. Production uses OIDC issuer, audience, expiry, algorithm, signature, and JWKS verification. Local development uses an HS256 provider with the same verified-claims contract. Development authentication is rejected during production startup. Entra ID, Okta, Auth0, and Keycloak remain configuration choices rather than application dependencies.

Opaque service-account tokens use a separate verifier backed by SHA-256 hashes, expiry, revocation, and last-used metadata. Raw service tokens are returned exactly once.

## Consequences

The application never accepts `userId` or `organizationId` as trusted headers or body fields. OIDC user provisioning remains an administrative/pre-provisioning concern. JWKS keys are cached briefly; discovery metadata and refresh-token/browser BFF flows remain future work.
