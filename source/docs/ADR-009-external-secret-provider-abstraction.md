# ADR-009: External secret-provider abstraction

Status: Accepted

The platform uses one provider interface for validation, resolution, rotation, and deletion, with adapters for Vault, AWS Secrets Manager, Azure Key Vault, Google Secret Manager, and local development. Provider credentials come from workload identity or another provider reference. This avoids coupling execution and inventory APIs to one vendor while preserving provider-native audit and rotation behavior. Adapter feature parity and cloud-specific identity configuration are operational responsibilities.
