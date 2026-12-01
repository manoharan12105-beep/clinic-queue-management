# Clinic Queue Management System · Requirements

The clinic needs a reliable answer to two questions during service: which patient should the doctor call, and which number should people in the waiting room watch for? Staff also need a record of today's activity. The same registration drives all three experiences, with different permissions for each audience.

## Confirmed requirements

| ID | Client requirement |
| --- | --- |
| R01 | Front Desk and Doctor sign in securely. Use Spring Security, BCrypt password hashes, JWT authentication and backend role checks on every protected operation. |
| R02 | Front Desk registers a patient with name, age, mobile number and doctor selection. Validate incoming requests. |
| R03 | Assign the next number automatically per doctor and Asia/Kolkata business date. Staff never enter it. Simultaneous registrations for the same doctor and business date must receive distinct numbers. |
| R04 | A doctor sees their own current and upcoming patients, calls the next patient and marks the currently called patient Done. Enforce ownership for reads and mutations. |
| R05 | An anonymous waiting-room page shows each doctor's identification, currently called number and next three numbers. Refresh automatically within a few seconds. |
| R06 | Exclude names, mobile numbers and all other sensitive patient details from public access. Enforce this in the backend and at the database access layer. |
| R07 | Front Desk sees today's registered patients. Record registration, called and done timestamps as the corresponding events occur. |
| R08 | Provide responsive, accessible screens with legible typography, clear actions, and meaningful loading, empty, error and success states. Prioritize fast entry at reception, focused controls for doctors and distance readability in the waiting room. |

The [product requirements](product-requirements.md) map each ID to observable acceptance criteria. Those criteria are planned checks.

## Confirmed engineering constraints

- One modular Spring Boot application, one deployable JAR and one PostgreSQL database. Internal modules communicate through Java services. The React client uses REST over HTTP.
- React, Vite, JavaScript, HTML5, CSS3, React Router and Axios on the frontend. Java 21, Maven, Spring Web, Security, Data JPA, Hibernate and Bean Validation on the backend.
- Target Docker and Docker Compose, Nginx on EC2, PostgreSQL on RDS, Git, GitHub and GitHub Actions for CI/CD. Use Postman for API verification. Additional technologies require justification. Microservices and Kubernetes are outside the architecture.
- Apply relational constraints, appropriate indexes and transactional updates. Keep credentials and environment files out of version control. Return safe errors. Verify unauthenticated, forbidden and cross-doctor operations throughout development.
- Explain the concurrency strategy and major screen layouts before implementing them. Maintain API, setup, environment, testing, security and deployment documentation as those parts become available.

## Working assumptions

A registration represents a visit. The brief supplies a mobile number for that visit but gives no rule for identifying a returning patient. The proposed model preserves registration details as entered for each visit. Ascending assigned number is the proposed interpretation of “next.” Both assumptions are subject to clinic review.

## Confirmed clinic time policy (Q1)

The clinic business date uses the IANA timezone `Asia/Kolkata` (UTC+05:30). Use one centralized, configurable timezone setting with that value for business-date calculation and clinic-local presentation. Store registration, call and completion timestamps as UTC instants. Convert them to Asia/Kolkata wherever clinic-local dates and times are displayed.

The registration instant determines which daily counter and registration report include the visit. For example, on 1 December at 18:29:59 UTC, the clinic time is 1 December at 23:59:59. One second later, the clinic date is 2 December and the new registration uses the 2 December counter for that doctor. The date boundary assigns new registrations to their business date. Handling visits already in progress is a separate decision.

## Open clinic decision (Q2)

The handling of unfinished visits at day end remains open for both waiting and already-called patients. Options include carrying visits forward, closing them, resetting the queue, or preserving the records for manual handling. The choice determines which visits remain eligible, whether any numbers change, what staff and the public display see, and how unserved visits appear in reporting.
