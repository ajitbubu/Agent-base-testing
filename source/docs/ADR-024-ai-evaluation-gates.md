# ADR-024: Evaluation gates and feedback isolation

Status: Accepted

Provider/model/prompt combinations require versioned safety and quality evaluations. Safety acceptance requires no known secret or injection bypass and at least the documented pass threshold. Human feedback is stored for analysis but never triggers online training. Offline reuse requires explicit tenant governance and a new evaluation cycle.
