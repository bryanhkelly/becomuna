# Curriculum plan import

Date: 2026-12-23. Product owner directed: "Start the plan import", including reserving the migration id. Curriculum Studio.

## Meaningful changes

- **0180-curriculum-plan-import.** The three rehearsed closure candidates are now a migration, with their logic unchanged.
  - `scaffold_curriculum_plan` creates a plan's courses as private drafts; `fulfill_curriculum_content` loads readings and videos into them.
  - `read_curriculum_plan` also returns the created courses and whether each planned item can be loaded. `list_curriculum_plan_imports` is new.
  - A trigger refuses to publish an imported course. Internal helpers are not executable by the application role.
  - It only adds functions and the trigger, so it may be applied to primary before the API release. Its allocation was committed to main first.
- **API.** `importCurriculumPlan`, `listCurriculumPlanImports`, `getCurriculumPlanImport` and `loadCurriculumPlanContent` under `/api/v1/curriculum/plan-imports`. A plan that is not valid is refused with the field or reference at fault (422); a stored file that cannot be read is a service failure (503). `app.ts` gives Programs the Files service, so Programs does not import Files.
- **Web.** Curriculum Studio's Import curriculum plan step now confirms rights and creates the drafts, lists earlier imports, shows each course's required content and every planned item's state, and loads chosen files. It uses the existing `CurriculumLibraryPage` slot, with no Brentwood change.

## Verification

- `scenarios/curriculum_plan_import.sql` runs as the application role: atomic failure, replay and conflict, unmanaged or foreign sources, partial placement, shared readings, lost links, revoked rights, refused publication, the import list, and an operation-scoped workspace refused.
- `apps/api/tests/integration/curriculum-plan-import.test.ts` takes a synthetic two-course plan through upload, scan, rights, import, content loading and readback over HTTP, then checks that publication is refused after an approved review, that withdrawn rights stop loading, and that another organization is refused.
- `apps/api/tests/curriculum-plan.test.ts` and `apps/web/tests/curriculum-plan-import.test.tsx` cover refusals before any write, the content states, retry keys and the screen.
- There is no local PostgreSQL, so the scenario and the integration test run in CI only.
- The browser regression has no private storage, so it does not upload a plan. The screen's upload path is covered by component tests, not a browser.

## Remaining work

- 0180 was applied to primary later the same day; see the [primary 0180 log](2026-12-23-primary-0180.md). The production API must be released from main to serve the routes.
- Publishing imported courses: delivery readiness and editorial review of loaded content, then replacing the trigger.
- Later plan revisions, replacing loaded content, export, and content kinds other than reading and video.

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Ingestion execution brief](../../intake/curriculum-ingestion/README.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
