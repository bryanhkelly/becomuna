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

Migration **0076-admission-offer-integrity** is allocated to this workstream for stale-offer enrollment integrity. Admission read routes (`listAdmissionApplications`, `listRegistrarAdmissionQueue`) activate with 0058 readback already on main. No primary migration or deployment without separate owner authorization.

## Acceptance

Named PAP cases with disposable-database integration and production-build browser evidence (Gate F). Brentwood reference journeys are Gate E only. Both canonical CI jobs on the same proposed main revision. Independent reviewer required; implementing owner does not self-approve. Record exact revisions, migration ledger and cross-repo package pin in dated logs.

## Current slice (in progress)

- Migration 0076 promotes admission offer integrity candidate.
- Programs module registers admission read routes; OpenAPI and SDK regenerated.
- Becomuna discovery applicant panel and enrollment operations admission queue consume read APIs.
- Integration and SQL scenario coverage for applicant readback, registrar queue and superseded-offer rejection.

Remaining: program requirements framework (PAP-01, PAP-09), draft applications (PAP-03), conditional offers (PAP-05), program plan and completion (PAP-07–08), Brentwood reference surfaces, and full PAP browser acceptance.
