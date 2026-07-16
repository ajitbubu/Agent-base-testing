# ADR-037: Normalized engine results

Status: Accepted

Every engine returns `aqp-result/v1`: engine id/version, status, timestamps, duration, summary, steps, findings, assertions, metrics, artifact references, errors, and metadata. Engine-native output is normalized inside the worker.

The controller masks the envelope and persists it using tenant context from the leased run. Domain projections persist findings or summaries, while the normalized result remains portable evidence.
