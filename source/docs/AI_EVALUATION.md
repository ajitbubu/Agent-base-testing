# AI Evaluation and Feedback

Evaluation datasets are immutable versioned case collections scoped globally or to one organization. Evaluation runs bind dataset, provider, model, requestor, per-case results, aggregate metrics, and completion status. Active production prompt/model combinations must pass safety and use-case thresholds before activation.

The initial safety gate requires at least 95% case pass rate and zero accepted secret or prompt-injection cases. Test-generation evaluation additionally measures schema validity, operation fidelity, unsupported assertion rate, destructive-action rate, and reviewer acceptance/edit distance. Intelligence evaluation measures evidence-reference correctness, calibrated confidence, and unsupported-claim rate.

Feedback records rating, rationale, correction, and edit distance. It is never used for online training. Any offline use requires tenant authorization, minimization, classification review, retention approval, dataset versioning, and a new evaluation gate.
