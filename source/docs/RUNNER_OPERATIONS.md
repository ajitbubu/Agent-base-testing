# Runner operations and troubleshooting

- Offline: verify outbound TLS/DNS, credential expiry/revocation, clock synchronization, and control-plane trust roots.
- Incompatible: upgrade or roll back to the supported major version; incompatible runners receive no leases.
- Capacity: compare `activeJobs` with `maxConcurrency`, pool assignments, capabilities, and project scope.
- Policy violation: confirm target host/CIDR is explicitly approved; never widen to `0.0.0.0/0` in restricted mode.
- Rotation: call the rotate endpoint, atomically replace the encrypted local credential, then confirm heartbeat before retiring the previous installation.
- Revocation: revoke centrally, stop the service, remove encrypted configuration, and inspect audit events.
- Orphaned Jobs: the controller reconciles labeled Jobs against active attempts and removes unknown or canceled Jobs. Investigate cleanup alerts before manual deletion.
- Upgrade: auto-update is optional and disabled by default. Stage upgrades, verify signature/SBOM/compatibility, drain, replace, and confirm heartbeat metadata.
