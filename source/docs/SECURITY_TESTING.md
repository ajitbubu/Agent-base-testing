# Security testing guide

Only scan owned, explicitly authorized targets. `safe-baseline` sends a low-impact request and evaluates transport and headers. Requests and concurrency are capped, destructive checks are disabled, and production needs reviewed policy. Suppression and risk acceptance are elevated, expiring, and audited.
