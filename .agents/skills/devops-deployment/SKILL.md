---
name: devops-deployment
description: Plan or review approved Docker, Compose, EC2, RDS, Nginx and GitHub Actions releases and rollback.
---

# Devops deployment

Map the release to the single backend JAR, React build and PostgreSQL schema. Keep local Compose settings distinct from production RDS credentials and migration privileges.

Plan reproducible artifacts, Nginx routing, runtime secrets, database reachability and readiness checks. Verify staff and restricted display connections independently.

Specify smoke checks and rollback criteria. Evaluate schema compatibility with the prior application artifact before a rollback. Perform external changes only within the approved release scope.