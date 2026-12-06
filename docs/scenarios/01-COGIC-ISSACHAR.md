# SC-01 — COGIC Phase 1 — Issachar leadership training

## Objective and assumptions

Proposed free pilot: one centrally approved one-hour leadership training, self-paced by default, with national oversight and jurisdiction/church attribution. Target scale up to 100 congregations is a planning assumption; use small synthetic fixtures. Site activation is not required for an affiliated leader to participate.

## Personas and scope

National program admin/executive, jurisdiction leader, church leader, learner, registrar/support, unrelated actor. Establish actual grants and workspace scopes from the shared ecosystem; test denied access as well as permitted access. Public visitors remain unauthenticated until required.

## Business rules

National owner approves version and completion criteria; participant chooses or validates affiliation without forcing a site. Free enrollment; replay-safe progress and completion. Certificate only after required evidence; approved attribution changes preserve history. National/jurisdiction/local views obey actual scope and privacy.

## Required end-to-end journeys

Each row is required unless the owner documents an intentional exception. Begin with U; record actual route, SDK operation, role/scope, dependency and evidence in per-scenario coverage. Use canonical functionality, not scenario-specific production pages.

| Step     | Persona                    | Action and expected experience                                                                                |
| -------- | -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| SC-01-01 | National admin             | Create or reuse national organization, jurisdictions, church affiliations and role grants                     |
| SC-01-02 | Program admin              | Configure branded public landing page, publish approved one-hour curriculum, assessment and enrollment policy |
| SC-01-03 | Church/jurisdiction lead   | Receive invitation, discover program, activate participation without requiring site creation                  |
| SC-01-04 | Learner                    | Discover public program, authenticate, select affiliation, register free, receive confirmation                |
| SC-01-05 | Learner                    | Access video/materials, save/resume progress, take assessment and provide feedback                            |
| SC-01-06 | Program admin / learner    | Verify completion policy, issue and view authorized certificate                                               |
| SC-01-07 | Church / jurisdiction lead | Review own attributed registrations, progress, completion and coverage                                        |
| SC-01-08 | National executive         | Review adoption, participation, completion, feedback and jurisdiction/church drill-down                       |
| SC-01-09 | Support / registrar        | Correct affiliation or enrollment with history; verify downstream reports and credential policy               |

## Exception and integrity checks

Unaffiliated learner, duplicate signup, church without site, failed assessment, withdrawn curriculum version, revoked leader access, cross-jurisdiction denial, replayed completion and correction. Verify independent records and scoped projections, applicable replay/concurrency/correction and no external side effects. Preserve audit history.

## Reporting outcomes

Invited/activated churches, enrolled, started, completed, assessment pass and survey response; define denominators and distinguish unknown attribution. Reconcile to independently read persisted records and authorized projection; show coverage and time window.

## Execution and acceptance

Execute the common scenario standard in the assigned gate. At Gate E use permanent routes and registered Brentwood stubs for genuine gaps, with real authorization and explicit valid checkpoints where an upstream action is missing. Never mark unexecuted transactions as passed. At Gate F execute the full authenticated chain without checkpoint shortcuts, remove required stubs, run affected regression and reconcile actual business outcomes. Coordinate shared capabilities and current PRs with the serial owner. Record exact evidence, gap and stub IDs, PR/main status and release blockers. All fixture assumptions require validation before production use.
