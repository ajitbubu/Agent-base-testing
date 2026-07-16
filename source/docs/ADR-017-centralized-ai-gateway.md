# ADR-017: Centralized AI gateway

Status: Accepted

All model traffic passes through one control-plane gateway. Product services cannot call provider adapters directly. This concentrates tenant policy, minimization, masking, safety checks, quotas, routing, circuit state, audit metadata, and usage accounting in one deny-by-default boundary. The tradeoff is a shared dependency; durable generation and fail-closed behavior limit its blast radius.
