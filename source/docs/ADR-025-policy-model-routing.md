# ADR-025: Policy-based model routing and fallback

Status: Accepted

Routes must satisfy tenant provider/model allowlists, capability, region, classification, private-model policy, enabled state, evaluation, health, circuit state, quotas, and cost ceilings. Fallback is off by default and, when enabled, is evaluated as a fresh route rather than inheriting the primary route's decision. No available approved route is a denial.
