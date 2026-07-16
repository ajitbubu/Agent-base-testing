# ADR-039: Tenant home-region policy

Status: Accepted

Persist a single home region plus explicit permitted and prohibited execution, AI, artifact, backup, and runner regions. Routing derives organization identity from authentication and fails closed when no healthy compliant target exists. Home-region changes use audited migration jobs, never an ordinary patch.
