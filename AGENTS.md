# Working on Clinic Queue Management System

This small-clinic application serves Front Desk, doctors and a public waiting-room display. Begin with the [requirements register](docs/requirements.md), [acceptance criteria](docs/product-requirements.md), [architecture blueprint](docs/architecture.md) and [database design](docs/database-design.md). Preserve the distinction between client requirements, proposed implementation decisions, working assumptions and open clinic policy.

## Engineering conventions

- Keep one Spring Boot modular monolith, one JAR and one PostgreSQL database. Use Java services between modules and REST between React and Spring. Keep identity, queue and public display responsibilities explicit.
- Use Java 21, Maven, Spring Web, Spring Security, JWT, BCrypt, Spring Data JPA, Hibernate and Bean Validation. Use two-space indentation, constructor injection, thin controllers, service transactions, explicit DTOs and centralized safe errors.
- Use React, Vite, JavaScript, HTML5, CSS3, React Router and Axios. Organize components around workflows, preserve keyboard access and responsive layouts, and explain layout decisions before building major screens.
- Use Git, GitHub, Postman, Docker, Docker Compose, Nginx, EC2, RDS PostgreSQL and GitHub Actions at the appropriate delivery phase. Justify additional dependencies.
- Derive doctor ownership from authenticated identity on every protected doctor operation. Verify access with two doctors. Restrict public data at the endpoint and database connection. Use synthetic patients in examples and checks.
- Keep secrets and environment files out of version control. Record safe errors. Explain allocation concurrency before implementation and test it against PostgreSQL.
- Use the centralized clinic timezone setting configured to `Asia/Kolkata` for business dates, queue allocation and clinic-local display. Store event timestamps as UTC instants. End-of-day handling for unfinished visits requires a clinic decision.

## Development workflow

1. Inspect requirements, current files and authorized scope. Identify affected acceptance criteria.
2. Propose the solution, files, dependencies, risks, edge cases and trade-offs. Obtain review before substantial modifications.
3. Implement the approved increment. Keep mandatory workflows ahead of optional features and review security as each workflow lands.
4. Run relevant builds, tests and checks. Report actual outcomes and remaining uncertainty. Explain how the change works and why the design fits the clinic.
5. Update affected documentation and suggest a meaningful commit message. Keep public documentation focused on the independent software project.

Phase 1 covers requirements, product, architecture, database design and project instructions. Application code and infrastructure require subsequent approval.

## Project skills

Use the skills in `.agents/skills/<name>/SKILL.md` when their task matches. In Codex CLI/IDE use the skill selector or mention `$skill-name` explicitly. Check the installed discovery result before reporting availability; selection for a particular task is a separate event.

| Task | Skill |
| --- | --- |
| Clarify workflows and trace acceptance | product-thinking |
| Sequence reviewable work and dependencies | engineering-planner |
| Design module and API boundaries | backend-architect |
| Implement Java/Spring behavior | springboot-engineering |
| Review layout and visual accessibility | frontend-design-taste |
| Implement React interactions and data flow | react-ui-engineering |
| Design constraints, transactions and indexes | database-engineering |
| Review access, credentials and disclosure | security-review |
| Plan or evaluate evidence against criteria | testing-review |
| Prepare or verify deployment and rollback | devops-deployment |
