# Program and curriculum detail pages with measures — 2026-12-21

## Scope

Owner-directed: the program and curriculum detail pages opened from the Programs and Curriculum cards show Classes, learners, attention items, draft readiness and an Intelligence tab, with the missing APIs built. Brentwood extended `ProgramProfilePage` and `CourseProfilePage` first (`97d494d` on Brentwood main). The owner directed skipping the CI wait on the verification branch; local verification below stands in for it.

## Meaningful changes

- **Migration `0161-program-record-measures`** (allocated on main in `ed59aad`, registered in the manifest, not applied to primary). Adds `get_organization_program` (one program the organization publishes: latest version and description, offerings, the Classes of its deployments in its own operations with schedule, delivery, capacity, sites and enrolled and completed counts, and measures: seats filled, eight weeks of new enrollments, completion of ended Classes, attendance rate) and `get_organization_curriculum_measures` (Classes adopting a course, learners in them, completion, adoptions by version). Learner names need `manage_organization` or `write_enrollment`; the attendance rate needs `manage_organization`, `read_attendance` or `write_attendance`; otherwise both are null. A measure without a basis is null, never zero. Read only; it may be applied before the API release.
- **API**: `GET /api/v1/organizations/{organizationId}/programs/{programId}` (`getOrganizationProgram`) and `GET /api/v1/organizations/{organizationId}/curriculum/{courseId}/measures` (`getOrganizationCurriculumMeasures`), organization-wide workspace only. OpenAPI and SDK regenerated.
- **Brentwood**: promoted the archive built from clean `97d494da78eae04e33d3b29de16e9184e08d7588` (package smoke passed; vendor files, pin and lockfile integrity updated). It includes `560217b`, which the pending `verify/catalog-pages` branch promotes; that branch should take this newer pin when it merges.
- **Program page** (`program-record-page.tsx`): reads the new program record instead of two bounded list reads. Description, facts, offerings, a Classes tab, a Learners tab when permitted, attention items (a scheduled Class starting within four weeks and under half full; an active program with no Classes) and draft readiness, decided in `lib/program-detail.ts`. Intelligence composes `MetricCard` and `ReportChart` from the measures and shows "Unavailable" where a measure has no basis.
- **Curriculum page** (`curriculum-record-page.tsx`): draft readiness (units, review), an attention item when the latest version is unpublished while an earlier one is published, and an Intelligence tab from the curriculum measures.

## Verification

Local, Node 24 and PostgreSQL 16 (the accepted target is 18): `db:verify` after recompiling, `migrations:check` (161 migrations agree), the compiled schema applied to a disposable database, `contracts:check`, `sdk:check`, API and web typecheck, the new integration test `program-record-measures.test.ts` and the existing `organization-curriculum.test.ts` against disposable databases, the new `program-detail.test.ts`, `brentwood:check` and the full `npm run check` (see the commit). Canonical `verify` and `browser-regression` were not awaited before main, as the owner directed.

## Remaining work

- Apply `0161` to primary (separate owner authorization).
- The integration test covers an empty Class; enrollment, completion and attendance counts with real enrollments are not yet exercised.
- Course versions other than the latest cannot be opened yet, so `versionNotice` is unused here.
- The marketplace listing keeps its purchase panel; publisher-side measures for listings do not exist.
- Owner visual approval and independent acceptance of the integrated revision.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Page compositions](../../../../apps/web/page-compositions.json)
