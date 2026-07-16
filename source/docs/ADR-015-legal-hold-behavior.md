# ADR-015: Legal-hold behavior

Status: Accepted

An active matching hold is a hard deletion veto and requires organization-level elevated permission. Creation, changes, and release are audited. Release does not immediately delete data; normal retention evaluation must run again. This reduces accidental destruction while a matter is active. The platform provides preservation controls and evidence, not legal advice about when a hold is required.
