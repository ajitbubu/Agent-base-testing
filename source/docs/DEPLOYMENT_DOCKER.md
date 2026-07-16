# Docker Compose deployment

Use `deploy/runner/docker-compose.yml` for a customer runner. Obtain a short-lived registration token as an organization administrator, set an immutable `RUNNER_IMAGE`, `CONTROL_PLANE_URL`, a 32+ character `RUNNER_CONFIG_KEY`, and the envelope verification secret through a protected environment file. Run the one-time `register` command, then start the service normally. The container is read-only, capability-free, no-new-privileges, and stores only encrypted identity in its named configuration volume.

Docker local execution uses `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, resource limits, a memory tmpfs, and passes the signed envelope over stdin. Local Docker defaults to no network; explicitly designed development networking is required for target calls.
