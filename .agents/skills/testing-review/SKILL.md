---
name: testing-review
description: Derive clinic unit, integration, negative, regression and Postman API checks from acceptance criteria.
---

# Testing review

Map the changed behavior to the PRD. Use unit checks for pure rules, Spring integration checks for authorization and real PostgreSQL sessions for locking, rollbacks and effective grants.

Cover two registrations for one queue, two doctors with overlapping numbers, a stale Done, an empty queue and a public snapshot with synthetic private data when relevant. Include before-and-after state for denied writes.

Keep Postman examples reproducible with environment-provided credentials. Record fixture, command, expected and actual result and identify checks still pending.