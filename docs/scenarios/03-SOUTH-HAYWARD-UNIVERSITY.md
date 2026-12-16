# SC-03 — South Hayward Community University

## Objective and assumptions

Independent community education provider with public discovery and diverse adult programs. Proposed examples include diabetes education, digital skills, emergency preparedness, air-health ambassadors and community workshops. Use fictional instructors and no patient/health records; illustrative portfolio not confirmed schedule.

## Personas and scope

University admin, site admin, program administrator, instructor, registrar, public resident/learner, partner/funder analyst, unrelated actor. Establish actual grants and workspace scopes from the shared ecosystem; test denied access as well as permitted access. Public visitors remain unauthenticated until required.

## Business rules

One branded university with multiple program types, faculty, partners, sites and modalities. Free events and multiweek programs use canonical registration/enrollment. Event versus native Class semantics follow existing architecture. No medical data capture beyond explicitly authorized minimal educational evaluation.

## Required end-to-end journeys

Each row is required unless the owner documents an intentional exception. Begin with U; record actual route, SDK operation, role/scope, dependency and evidence in per-scenario coverage. Use canonical functionality, not scenario-specific production pages.

| Step     | Persona                                   | Action and expected experience                                                                                             |
| -------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| SC-03-01 | University admin                          | Configure independent organization, community site, brand, Launch Studio and staff roles                                   |
| SC-03-02 | Program admin                             | Publish faculty profiles, program catalog, single seminar and multi-session program with in-person/virtual/hybrid variants |
| SC-03-03 | Public resident                           | Browse/search offerings, see schedule, accessibility, faculty and program detail                                           |
| SC-03-04 | Resident / registrar                      | Register or enroll, handle capacity/waitlist and confirmation/reminder preferences                                         |
| SC-03-05 | Instructor / facilitator                  | Manage roster, launch in-person or approved Zoom/Teams session and distribute materials                                    |
| SC-03-06 | Learner                                   | Attend seminar or multiweek Class, access resources and complete education feedback                                        |
| SC-03-07 | Registrar / program admin                 | Correct attendance, cancel/reschedule, manage completion and participant communication                                     |
| SC-03-08 | Resident                                  | View history and discover/register in another program                                                                      |
| SC-03-09 | University executive / authorized partner | Review portfolio, participation, outcomes, funding-specific authorized aggregates                                          |

## Exception and integrity checks

Anonymous visitor cannot access roster, full seminar/waitlist, canceled event, invalid or revoked meeting grant, opt-out of external communications, unauthorized partner data access. Verify independent records and scoped projections, applicable replay/concurrency/correction and no external side effects. Preserve audit history.

## Reporting outcomes

Unique residents and registrations, event attendance, repeat participation, program completion, survey response, modality and partner reporting coverage. Reconcile to independently read persisted records and authorized projection; show coverage and time window.

## Execution and acceptance

Execute the common scenario standard in the assigned gate. At Gate E use permanent routes and registered Brentwood stubs for genuine gaps, with real authorization and explicit valid checkpoints where an upstream action is missing. Never mark unexecuted transactions as passed. At Gate F execute the full authenticated chain without checkpoint shortcuts, remove required stubs, run affected regression and reconcile actual business outcomes. Coordinate shared capabilities and current PRs with the serial owner. Record exact evidence, gap and stub IDs, PR/main status and release blockers. All fixture assumptions require validation before production use.

## Registration entry checks

For SC-03-03 and SC-03-04, open a saved class link while signed out and while signed into a different institution. Confirm that switching retains the class, declining leaves the current workspace unchanged and an unrelated staff account cannot select a hidden institution. Exercise a learner without any staff role separately. Check that no registration is submitted by navigation alone.

For SC-03-04, create a scheduled class link from the authorized class record. Check the public /go/:code route before activation, while active, after expiration and after revocation. During the active window, verify that the registration page reads the same class after sign-in and that an unrelated account cannot enroll without eligibility.
