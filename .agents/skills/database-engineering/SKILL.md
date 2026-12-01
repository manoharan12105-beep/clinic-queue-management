---
name: database-engineering
description: Design or review clinic PostgreSQL relations, constraints, indexes and concurrency-sensitive transactions.
---

# Database engineering

Read the logical model. Identify the scope of each invariant and express uniqueness and foreign keys at that scope. Keep registration instants distinct from clinic dates.

Trace two concurrent allocations including the first row of a day and a rollback after number assignment. Test doctor transitions using separate sessions. Check lock order and verify indexes against actual query predicates.

Document effective view-owner and reader privileges when changing public relations. Record how existing rows and pending clinic policies affect schema changes.