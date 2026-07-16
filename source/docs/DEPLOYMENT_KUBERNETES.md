# Kubernetes deployment

Install `deploy/helm/aqp-control-plane` into the control-plane namespace and `deploy/helm/aqp-runner` in customer clusters. Replace every example image with a verified digest, create controller/envelope/database/Redis secrets out of band, and configure private registry credentials if required. Enable Vault CSI or cloud workload identity only through the corresponding values and provider installation.

Run `helm lint`, render with `helm template`, and apply policy checks before deployment. Verify Restricted Pod Security admission and a CNI that enforces ingress and egress NetworkPolicy. The controller Role is namespace-scoped to Jobs, policies, pods, and logs. Execution service accounts do not mount Kubernetes tokens.
