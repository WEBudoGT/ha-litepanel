# Security model

Treat every viewer as hostile. The HA connection has administrative power.
Never return credentials or relay client-supplied HA commands. Check actual
peer, origin, dashboard, entity, action, capability and bounds on the server.
A dashboard is one security principal. All attached devices share all of its
grants, even on a hidden page. Visibility rules are presentation only.

Place obsolete tablets in a separate VLAN. Allow only DHCP, local DNS, time
and TCP to the viewer endpoint. Deny the management network, Core, Ingress,
other clients and the internet. Reserve device addresses. NAT, address reuse
or spoofing can defeat IP controls. Use optional device credentials and TLS
where possible. Plain HTTP exposes traffic and credentials to observers.
Review automations triggered by otherwise harmless changes before granting
write access. Report issues privately to the repository maintainer, with
credentials, addresses and dashboards redacted.

## Operational checks

* In app mode use a current Supervisor with X-Remote-User-Groups. Both
  HTTP and upgrade paths require the Supervisor socket peer 172.30.32.2
  and the system-admin group. Neither a forwarded address nor request
  headers alone establish identity. Keep the Docker bridge private.
* For viewer access set the exact public origin where possible. Preserve
  Host, replace forwarded headers at the trusted edge and reject unexpected
  virtual hosts. Do not add an entire LAN as a trusted proxy.
* A device key is a random per-dashboard bearer secret. Store the initial
  value securely. Only its digest is persisted on the server. Remove a
  compromised device under Access and save. Rotate any shared keys too.
* Save a disabled dashboard to immediately disconnect its viewers. An
  already delivered service call may still complete. Access revocation
  cannot erase information previously displayed or cached on a client.
* Protect backups and exports as sensitive material. If a Supervisor
  credential is exposed, disconnect the app and rotate credentials through
  the appropriate Home Assistant administration procedures. For standalone
  deployments revoke the exposed token and provision a replacement.
* Test releases against a disposable HA environment and independently
  review the security boundary before controlling real locks or gates.
