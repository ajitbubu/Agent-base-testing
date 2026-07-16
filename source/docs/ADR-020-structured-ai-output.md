# ADR-020: Structured output and deterministic validation

Status: Accepted

Generation and analysis use versioned JSON schemas. Provider output is untrusted until platform schema, operation fidelity, assertion, URL, secret-reference, and destructive-action checks pass. Invalid output is not persisted as a candidate. Free-form text may explain a result but cannot drive execution or authorization.
