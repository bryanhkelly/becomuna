# APP-02 implementation register

Date: 2026-12-04

## Scope

The web application consumes the canonical generated SDK and Brentwood package. It adds program catalog, curriculum governance, institutional deployment, native Class, registration, admissions, capacity, waitlist, enrollment, transfer, repeat, cohort, and completion-policy administration.

The application keeps one native Class route at `/classes/:classId`. APP-00 role/context state selects the registrar/operator administration view or the APP-03 learner workspace for the same Class record. All browser mutations go through the generated HTTP client and use API-confirmed refetches and idempotent replay keys. No direct database, alternate RPC, Section, or QA-only API path is present.

## Route and operation map

| Package                                      | Route                                        | Supported operations                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A02-01 Program catalog                       | `/programs`, `/catalog`                      | `listPrograms`, `listOfferings`, `publishOffering`                                                                                                                                                                                                                                                                                |
| A02-02 Curriculum Studio                     | `/curriculum`                                | `registerContentAsset`, `grantContentRights`, `authorCurriculum`, `reviewCurriculum`, `publishCurriculum`, `adoptCurriculum`, `withdrawCurriculum`, `importCurriculumPlan`, `loadCurriculumPlanContent`, `getCurriculumPlanImport`, `listCurriculumPlanImports`, `reviewCurriculumPlanCourse`, `createCurriculumPlanFileDownload` |
| A02-03 Tracks and supplements                | `/curriculum`, `/classes/:classId`           | `publishCurriculumSupplement`, `publishInstructionalTrack`, `listInstructionalTracks`                                                                                                                                                                                                                                             |
| A02-04 Program deployment                    | `/deployments`, `/deployments/:deploymentId` | `listDeployments`, `getDeployment`, `deployOffering`                                                                                                                                                                                                                                                                              |
| A02-05 Native Class                          | `/classes`, `/classes/:classId`              | `placeClass`, deployment projections, `getClassCurriculum`                                                                                                                                                                                                                                                                        |
| A02-06 Registration and consent              | `/classes/:classId`                          | `getClassRegistration`, `setClassRegistration`, `publishRegistrationConsentPolicy`                                                                                                                                                                                                                                                |
| A02-07 Admissions and enrollment             | `/enrollments`                               | `submitApplication`, `decideApplication`, `enrollInClass`, `listEnrollmentPlacements`, `getClassRoster`                                                                                                                                                                                                                           |
| A02-08 Capacity and waitlist                 | `/enrollments`                               | `holdClassSeat`, `joinClassWaitlist`, `claimClassSeat`, `releaseClassSeat`                                                                                                                                                                                                                                                        |
| A02-09 Withdrawal, transfer, repeat, cohorts | `/enrollments`                               | `withdrawClassEnrollment`, `transferClassEnrollment`, `authorizeClassRepeat`, `openCohort`, `joinCohort`, `associateCohortClass`                                                                                                                                                                                                  |
| A02-10 Roster readiness                      | `/classes/:classId`                          | `getClassRoster`, registration, curriculum, and track projections                                                                                                                                                                                                                                                                 |
| A02-11 Completion policy                     | `/completion`                                | `publishCompletionPolicy`, `adoptClassCompletionPolicy`                                                                                                                                                                                                                                                                           |
| A02-12 Cross-product lifecycle               | `/programs`, shared record routes            | Canonical offering, deployment, Class, enrollment, curriculum, and policy IDs                                                                                                                                                                                                                                                     |

## Curriculum Studio extension (owner direction, December 15)

External curriculum plans and content are independently importable targets; the current authoring operation remains course-version scoped. See [Curriculum Studio product requirements](../product/CURRICULUM-STUDIO.md) and [ingestion intake](../development/intake/curriculum-ingestion/README.md). Plan import, content loading and readback are active for a plan's first revision (migration 0180) and create private drafts only. A ready course is published after a review of its current content (migration 0182). Later revisions and export are not active. Keep existing APP-02 governance and adoption rules.

## Acceptance scenarios

The UI exposes the following reusable scenario IDs for authenticated acceptance against an approved runtime:

- `APP02-S01-COMMUNITY-LEARNING`: curriculum version, offering, deployment, four-session native Class, registration, represented-person consent, enrollment, and cross-persona learner readback.
- `APP02-S02-ACADEMIC-CLASS`: common Class enrollment path with exact credit mode; no grade or credit awarded by enrollment.
- `APP02-S03-CAPACITY-CONSENT`: capacity-one competing claims, authoritative waitlist/reservation state, conflict recovery, claim, release/promotion, and expiry.
- `APP02-S04-TRANSFER-REPEAT`: source/destination lineage, denied cross-operation transfer, and separate authorized repeat attempt.
- `APP02-S05-CURRICULUM-GOVERNANCE`: unapproved publication denial, independent review, immutable adoption, withdrawal, replay, and unauthorized-rights denial.
- `APP02-S06-CONTEXT-USABILITY`: organization/operation switching, deep-link authority, 320px reflow, empty, denied, loading, and error states.

## Verification performed

- `npm run build --workspace @becomuna/web`: passed after APP-02 route integration.
- Focused `eslint` for APP-02 files and shell integration: passed with zero warnings.
- Focused Prettier check: passed.
- Strict scoped TypeScript checks for APP-02 pages and generated operations: passed.
- Browser sign-in shell at `http://localhost:5173`: rendered; 320px body width matched the 320px viewport with no horizontal overflow.

## External blockers

1. Authenticated APP-02 browser acceptance requires the approved API/database and centrally activated native synthetic personas. The shared APP-00 component owns session acquisition, so APP-02 does not depend on OIDC or any external identity-provider configuration.
2. `apps/api/tests/integration/programs-enrollment.test.ts` is the approved disposable persisted-readback scenario, but its bootstrap hardcodes Unix `sudo -u postgres`. On this Windows host it fails before resetting, migrating, or accessing the named test database.
3. Repository-wide `contracts:check` and `sdk:check` currently report generated drift from the concurrent in-progress baseline. This APP-02 implementation does not regenerate or hand-edit those artifacts.
4. Full web typecheck is currently blocked by concurrent APP-03 learner files that reference generated paths not present in the current canonical SDK. APP-02 scoped TypeScript checks and the Vite production build pass.

## Ownership handoffs

- APP-01: institution, site, space, person, role, and operation records.
- APP-03: represented-person registration discovery, consent acceptance/revocation, learner visibility, and learner study actions.
- APP-04: Class staffing, schedule, and scheduled instructional runtime.
- APP-05: site qualification and branded publication; website publication is not operating authority.
- APP-06: specialized guardian/family intake, school-of-record admission offers, signatures, and SIS recovery.
- APP-07: pricing, payment, funding, benefit, licensing, and entitlement state.
- APP-08: reporting and analytics.
- Backend owners: any missing list/detail contract, curriculum blueprint/import/export capability, teacher guide, standards mapping, or class editing/archival operation must be added canonically before UI activation.
