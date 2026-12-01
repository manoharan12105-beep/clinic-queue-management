---
name: security-review
description: Review clinic authentication, JWT validation, doctor ownership, public data access and secret handling.
---

# Security review

Map anonymous, Front Desk and Doctor requests to backend checks and database principals. Review signature, expiry, issuer and audience validation and BCrypt handling. Inspect error paths and logging for credential or patient disclosure.

Compare two doctor identities on reads and writes using synthetic records. Check the public DTO allowlist, qualified datasource, effective grants and failure behavior with display access revoked.

Report findings by affected boundary, evidence, impact and targeted remediation. Distinguish design review from controls exercised against a running system.