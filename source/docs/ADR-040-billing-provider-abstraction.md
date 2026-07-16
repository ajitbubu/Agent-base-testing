# ADR-040: Billing provider abstraction

Status: Accepted

Keep subscriptions, metering, invoices, credits, and billing events provider-neutral. Manual enterprise billing is the baseline; Stripe, marketplace, and invoicing adapters translate signed external events. The platform stores provider identifiers and hashes but no payment instruments.
