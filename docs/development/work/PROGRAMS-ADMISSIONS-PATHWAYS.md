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

Migrations **0077-admission-offer-integrity** and **0078-admission-application-lifecycle** are registered on main manifest ([#172](https://github.com/bryanhkelly/becomuna/pull/172)); **0076-website-template-release-install** is owned by WS-LAUNCH-STUDIO — PAP does not modify that artifact or duplicate Launch’s authorization correction. Candidate SQL for offer integrity remains at `packages/database/schema/candidates/current-admission-offer-integrity.sql` for reference. No primary migration or deployment without separate owner authorization; disposable CI applies the full manifest through 0078.

| Related PR                                                                                                         | Disposition                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [#147](https://github.com/bryanhkelly/becomuna/pull/147)                                                           | Recover applicant history, registrar queue UI and integration assertions; close draft after #167 equivalents merge                                                                                     |
| [#152](https://github.com/bryanhkelly/becomuna/pull/152), [#155](https://github.com/bryanhkelly/becomuna/pull/155) | [#152](https://github.com/bryanhkelly/becomuna/pull/152) requirement foundation merges in slice 3; [#155](https://github.com/bryanhkelly/becomuna/pull/155) rehearsal only — do not merge as migration |

## Acceptance

Named PAP cases with disposable-database integration and production-build browser evidence (Gate F). Brentwood reference journeys are Gate E only. Both canonical CI jobs on the same proposed main revision. Independent reviewer required; implementing owner does not self-approve. Record exact revisions, migration ledger and cross-repo package pin in dated logs.

## Current slice (in progress)

- Manifest **0077** and **0078** on main; lifecycle HTTP and applicant/registrar consumers shipped via [#171](https://github.com/bryanhkelly/becomuna/pull/171) and [#169](https://github.com/bryanhkelly/becomuna/pull/169).
- Slice 3 integrates [#152](https://github.com/bryanhkelly/becomuna/pull/152) requirement adoption validation and stage evaluation (pure TypeScript; no new migration) plus disposable lifecycle integration tests.

- Web consumers for learning requirements and enrollment lifecycle: program record Requirements tab, learner program enrollment record from the person record, and Program progress in My Learning and Family ([log](../log/2026-12/2026-12-20-requirements-screens.md)).
- Web review and offer screens (2026-12-20): registrar review drawer in enrollment operations and applicant **Application and offer** workspace; see [log](../log/2026-12/2026-12-20-admissions-screens.md).

Remaining: program version publication wiring for requirement adoptions (PAP-01), conditional offers (PAP-05), program plan and completion (PAP-07–08), Brentwood reference surfaces, and full PAP Gate F browser acceptance.
