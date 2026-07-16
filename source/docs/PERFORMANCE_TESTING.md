# Performance testing guide

Scenarios declare target, environment, users, duration, requests, thresholds, and stop conditions. The k6-equivalent adapter runs bounded HTTP loops and normalizes throughput, error rate, percentiles, bytes, and checks. PostgreSQL stores summaries; raw series use external metrics storage. Baseline promotion is explicit.
