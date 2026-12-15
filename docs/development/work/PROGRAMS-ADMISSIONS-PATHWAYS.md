# WS-PROGRAMS-ADMISSIONS-PATHWAYS: Programs, admissions and pathways

Owner-dispatched joint assignment across bryanhkelly/becomuna and bryanhkelly/brentwood. See [intake entry](../intake/programs-admissions-pathways/README.md) and [execution brief](../intake/programs-admissions-pathways/EXECUTION-BRIEF.md). Brentwood companion brief governs reference presentation only.

## Outcome

Make programs first-class from discovery through application, admission, participation, progression, completion and recognition. One canonical database, API, generated SDK, Brentwood reference and Becomuna consumers. Reuse and extend existing admissions, enrollment and requirements infrastructure; no parallel engines.

Execute PAP-01 through PAP-15 per the execution brief. Complete P0 (PAP-01–10, PAP-15) before dependent P1. Sponsored education administration and regulated vocational compliance remain out of scope.

## Overlap and coordination

| Active work                     | Disjoint delta owned by PAP                                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WS-API-RECONCILIATION           | Site lifecycle WS01–WS10 bindings and reference adapter drift; PAP owns program/admission HTTP read routes, applicant/registrar UX and program journey contracts. |
| WS-CURRICULUM-MARKETPLACE       | Marketplace purchase and 0071 publication extensions; PAP consumes `publishOffering` without duplicating commerce activation.                                     |
| SHCU V2 / REFERENCE-ACCEPTANCE  | Noncredit workshop fixtures; PAP-15 regression only unless explicitly transferred.                                                                                |
| WS-REGISTRATION / WS-ATTENDANCE | Class registration and session attendance; PAP links offers to enrollment without replacing consent or attendance slices.                                         |

Migration **0077-admission-offer-integrity** is reserved for this workstream (stale-offer enrollment integrity) and must land **after** **0076-website-template-release-install** from [PR #166](https://github.com/bryanhkelly/becomuna/pull/166) integrates on main. Candidate SQL remains at `packages/database/schema/candidates/current-admission-offer-integrity.sql`. Admission read routes (`listAdmissionApplications`, `listRegistrarAdmissionQueue`) activate with 0058 readback already on main and require no new migration in slice 1. No primary migration or deployment without separate owner authorization.

| Related PR                                                                                                         | Disposition                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| [#147](https://github.com/bryanhkelly/becomuna/pull/147)                                                           | Recover applicant history, registrar queue UI and integration assertions; close draft after #167 equivalents merge |
| [#152](https://github.com/bryanhkelly/becomuna/pull/152), [#155](https://github.com/bryanhkelly/becomuna/pull/155) | Recover requirements graph and stage-evaluation rehearsal; extend, do not duplicate                                |

## Acceptance

Named PAP cases with disposable-database integration and production-build browser evidence (Gate F). Brentwood reference journeys are Gate E only. Both canonical CI jobs on the same proposed main revision. Independent reviewer required; implementing owner does not self-approve. Record exact revisions, migration ledger and cross-repo package pin in dated logs.

## Current slice (in progress)

- Migration 0077 (post-0076) will promote admission offer integrity candidate; 0078-admission-application-lifecycle candidate holds draft/withdraw/offer-response commands and detail readback (manifest allocation pending 0077).
- Programs module exposes admission read routes plus lifecycle commands; OpenAPI and SDK regenerated.
- Becomuna applicant panel and enrollment operations admission queue consume read and lifecycle APIs.

Remaining: program requirements framework (PAP-01, PAP-09), conditional offers (PAP-05), program plan and completion (PAP-07–08), Brentwood reference surfaces, ledger promotion for 0077/0078, and full PAP browser acceptance (verification agent).
