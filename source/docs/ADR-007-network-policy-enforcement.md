# ADR-007: Fail-closed network policy enforcement

Status: Accepted

Execution pods have no ingress and no egress by default. DNS is an explicit option. Kubernetes NetworkPolicy entries use explicit CIDRs and ports; wildcard IPv4, IPv6, and `*` access is rejected in restricted production mode. Project/pool policy is resolved before enqueue and recorded in the immutable snapshot. Hostname allowlists require an egress proxy or CNI with FQDN policy support and are not translated into unsafe broad CIDRs.
