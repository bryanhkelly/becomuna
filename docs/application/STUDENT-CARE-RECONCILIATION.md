# Student support, health and safeguarding UI reconciliation

## Scope

CAN OS reference: `docs/site-student-safeguarding-and-welfare.md`,
`src/modules/health/health-office-service.ts`,
`src/modules/incidents/incident-service.ts`,
`src/modules/safeguarding/safeguarding-service.ts` and academic intervention
integration tests. The reference is a functional target, not current legal or
operational acceptance evidence.

The learner, family, teacher and facilitator app uses existing SIS commands.
It does not add role grants, duplicate records or migrate a database.

| Capability             | Existing canonical contract             | App status                                                     |
| ---------------------- | --------------------------------------- | -------------------------------------------------------------- |
| Academic intervention  | POST /api/v1/student-support-plans      | Scoped roster form, goal, strategy, proposed review            |
| Medical event          | POST /api/v1/student-health-visits      | Scoped roster form, factual observation, occurrence and action |
| Restricted case        | POST /api/v1/student-safeguarding-cases | Scoped form for existing write_safeguarding authority only     |
| Authorized record read | GET /api/v1/restricted-student-records  | Staff detail, selected-subject learner/family status only      |
| Custody/pickup         | Existing SIS commands                   | Existing restricted screen, explicit command permissions       |

The structured form keys are JSON details/goals under the existing schema,
not new domain lifecycle fields. Proposed review is not a scheduled task.
Medical event recording does not authorize medication administration or
medical clearance. Case creation does not certify a finding, notify a
guardian, contact an outside agency or confirm an internal dispatch.

## Required backend handoff before declaring parity

Do not assign write_safeguarding to ordinary reporters: the existing
open_safeguarding_case command creates case-owner access for its actor.
Preserve a separate first-observer submission path for learners, guardians,
teachers and room facilitators; verify actor, actual site/class membership,
and recipient coverage. A reporter receives their own acknowledgment and
permitted protective instructions, not case access.

1. Academic intervention: referral intake, assigned coordinator/service,
   review and progress events, outcome, closure, correction lineage,
   disclosure-approved learner/family action plan, and reminder readback.
2. Health: incident/visit history, first-aid action and disposition, appropriate
   staff assignment, contact attempts versus confirmed contact, consent and
   medication policy, amendments and disclosure-approved guardian summary.
   Do not infer medical permission or diagnosis from recording a visit.
3. Behavior: ordinary conduct concerns, classroom disruption and peer conflict
   are not automatically safeguarding findings. Preserve incident participants,
   observations, review and appropriate restorative/support actions.
4. Safeguarding: submit-only intake, named primary/deputy/fallback coverage,
   restricted triage, case access assignment/revocation, protective actions,
   evidence/amendments, acknowledgment, external reporting facts and deadlines,
   follow-up and closure. Never automatically notify guardians or infer that
   an app receipt satisfies an external-reporting obligation.
5. Read projections: the existing restricted-student-records response carries
   raw authorized details; UI filtering is presentation, not authorization.
   Provide dedicated disclosure-approved family/learner summaries and
   purpose-scoped staff collections. Test dual-role/represented-subject access,
   revocation, cross-operation and cross-site denial, and protected payloads.
6. Site operations: approved local response policies and emergency contacts,
   non-app alternative, staff coverage and training; no claims of operational
   readiness or legal compliance without independent acceptance.

## Acceptance required

- Verify a roster-selected subject and an unrelated subject in separate
  authenticated teacher and facilitator journeys.
- With each distinct explicit permission, create only the corresponding record.
  Verify the persisted record and exact replay; deny changed payload replay.
- Revoke the permission and guardian scope, verify canonical API denial or
  omission; change represented subject and verify no stale record display.
- Confirm no safeguarding or custody details in family/learner presentation.
  Separately inspect the raw server response and ensure disclosure-approved
  projections before accepting any broader family rollout.
- Verify case-owner-only authority and a first-observer denial until the
  submit-only intake exists. Test notifications and emergency behavior without
  treating receipts as dispatch, findings or external reporting.
- Run lint, formatting, typecheck, unit tests, authenticated API regression and
  role-specific browser acceptance against the exact accepted head.
