# Product requirements

Reception needs a quick registration flow, doctors need an unambiguous next action, and people across the waiting room need to see progress without asking staff. The [requirements register](requirements.md) defines scope and owns the open clinic decisions.

## Workflows and proposed screen layouts

**Front Desk.** Place the four registration inputs together, followed by one submit action. Show the assigned number alongside the selected doctor after the server confirms the visit. Keep today's registrations and their activity timestamps visible below the form on narrow screens. Preserve entered values on validation errors. After an ambiguous network failure, let staff consult today's list before resubmitting.

**Doctor.** Give the current patient and the applicable action the most space. Show upcoming patients in queue order below. When a call or completion conflicts with another action, reload the queue and explain what changed. The backend makes the final transition decision.

**Waiting room.** Give each doctor a labeled section, with the current number largest and up to three upcoming numbers on a separate line. Show an explicit empty state when nobody is called. A failed refresh should make the age of the last successful update visible. Distinguish an empty queue from an unavailable feed.

These layouts are design proposals. Review their hierarchy and interaction states before building the screens.

## Acceptance and traceability

| Requirement | Acceptance criterion | Planned evidence |
| --- | --- | --- |
| R01 | AC01 · Valid staff credentials obtain a role-appropriate session. Invalid credentials fail, protected routes reject absent or invalid tokens, and a signed-in user with the wrong role is denied. Stored credentials use BCrypt. | Login and protected API integration checks; inspect a synthetic staff record. |
| R02 | AC02 · Front Desk selects a doctor and submits all four fields. Valid input creates one visit; missing fields and an unknown doctor produce a safe error and no visit. | Form walkthrough and API validation checks. |
| R03 | AC03 · Confirmation shows the server-assigned number and doctor. A submitted queue number cannot control assignment. Two concurrent registrations for the same doctor and Asia/Kolkata business date both commit with distinct numbers. Registrations immediately before and at local midnight use separate daily counters. | Two independent PostgreSQL transactions, response-to-row comparison, rollback case and a boundary check at 18:30 UTC. |
| R04 | AC04 · Doctor A sees A's queue in order, calls its next waiting patient and completes only the current visit. B's visits remain inaccessible and unchanged, including when A supplies B's visit identifier. | Two authenticated doctors; compare both queues before and after valid, foreign and stale actions. |
| R05 | AC05 · With four waiting patients and one called, an anonymous viewer sees the called number and the first three waiting numbers for the correct doctor. Show fewer when fewer are waiting. After a change, observe automatic refresh within a few seconds. | Browser observation timed from committed change to displayed result; include a doctor with an empty queue. |
| R06 | AC06 · The anonymous response contains only doctor identification and queue numbers. Direct access to patient details fails with the actual display database login. Loss of display access produces an unavailable feed. | Response key allowlist, direct database privilege checks and connection-failure test described in the blueprint. |
| R07 | AC07 · Front Desk sees visits registered on the current Asia/Kolkata business date. Display occurred events in clinic-local time and store them as UTC instants. Completing a visit preserves its original registration and call times. | Compare stored instants with displayed times and verify today's list on both sides of local midnight. |
| R08 | AC08 · Staff can complete both workflows with a keyboard and on a narrow screen. Errors identify the affected input, focus is visible and status is understandable without color. Current numbers are readable from the intended waiting-room distance. | Walk through loading, empty, success, validation and connection-failure states on each relevant screen. |

## Delivery order and decisions

After design review, deliver authentication and role checks, registration with atomic number assignment, doctor operations, the public display and daily activity. Verify security as each workflow lands. Deployment follows functional and security verification. Optional features follow the mandatory workflows.

The time target remains the client's “within a few seconds.” Polling cadence is an implementation choice. Queue order and visit identity use the working assumptions in the register. Cross-midnight acceptance examples for outstanding visits depend on Q2.
