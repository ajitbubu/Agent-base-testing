# Web Application

Page on sustained 5xx, failed `/status` probes, or saturation. Compare web replicas and request rate by region, verify `aqp-api` health, and scale only within the HPA maximum. Roll back the current release if the failure began at deployment. The web tier is recreatable; do not fail over tenant processing solely for a static-client failure.
