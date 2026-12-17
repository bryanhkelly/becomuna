# Classroom Connect execution brief

## Scope

Classroom Connect is the facilitated-instruction and classroom-operations experience: classroom and session operations, the live classroom, instructional delivery from the adopted curriculum, attendance and supervision, teacher and facilitator effectiveness, the student experience and classroom intelligence. It serves traditional classrooms, community learning sites, adult and ministry education, virtual, hybrid and facilitated independent learning. Class age designation (18+, under 18, all ages) is independent of delivery mode, room staffing, attendance and safeguarding. Explicit in-person minor safeguarding policy is required for authorized pickup. Adults may leave voluntarily; no guardian or staff release and no adult presence record may prevent instructional closure.

## Canonical sources

- Database: logical model and authored migrations; instruction-delivery tables (class sessions, delivery runs, session activities and releases, responses, device connections, supervision blocks and staff, physical presence, session attendance revisions).
- API: `apps/api/src/modules/instruction` (routes, service, repository) plus attendance-history routes; meeting launch in resources.
- Contract: generated OpenAPI and SDK; [WS-03 consumer contract](../../../api/workstreams/ws-03/consumer-contract.md).
- Web: facilitator console (`/sessions/:occurrenceId`), learner Classroom Connect (`/learning/classroom-connect`), room display, teaching dashboard and class detail scheduling.
- Brentwood: sole visual authority; missing patterns are added in Brentwood, not locally.

## Requirements

1. Every classroom operation has an intentional UI, system-consumer or system-only disposition recorded in the work traceability matrix.
2. Every operational UI action calls an authorized canonical API through the scoped SDK, with loading, empty, restricted, validation, failure and recovery states.
3. Authorization, tenant isolation and role-specific access are proven by denied-actor HTTP assertions, not inferred from RLS.
4. Acceptance scenarios cover instructor-led, adult community (SHCU as a primary, non-hardcoded scenario), multi-session professional development, ministry, facilitator-led digital, virtual/hybrid, self-paced, multi-classroom sites and supervised age-appropriate environments.

5. Resolve Class age designation from authorized organization/Program defaults at creation, persist the effective Class setting, validate restricted enrollment against canonical operation-scoped birth date, and evaluate mixed-age safeguarding per learner. Existing Class classification requires reconciliation; no automatic age assumption or retrospective weakening of safeguards.
6. Cover adult-only facilitated and onsite sessions, minor-only onsite and online sessions, mixed-age sessions, unknown birth date, the eighteenth birthday, and attempted unauthorized pickup or ordinary-departure bypass. Prove adult departure and run closure without guardian/staff release even when room coverage is enabled.

## Delivery gates

Local: typecheck, lint, format, architecture, Brentwood check/test/audit, docs check/test, db verify/apply/scenarios, migration chain and equivalence, instruction-delivery integration suite. Integration: both canonical CI jobs green on the same revision before main. Primary migration and deployment need separate owner authorization.

## Acceptance criteria

A workflow is complete only when its full lifecycle (preparation, instruction, participation, assessment, attendance reconciliation, completion) is verified with persisted readback, denial and browser evidence on the production build against a disposable database. Populated screens, green builds or simulated flows are not operational acceptance.
