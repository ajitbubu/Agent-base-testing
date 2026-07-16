# Contract testing guide

Create a contract, publish immutable versions, and record consumer/provider verification through `/api/contracts`. OpenAPI analysis detects removals and required additions. Pending verifications never count as passed. The model is tool-neutral so Pact-, schema-, or custom-compatible adapters can be added later.
