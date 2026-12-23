# Curriculum plan release

Date: 2026-12-23. Product owner directed: "Yes" to building the readiness and review step so imported courses can be published, and "Anyone with curriculum access" for who may approve. Curriculum Studio.

## Meaningful changes

- **0182-curriculum-plan-release.** Functions only; no table changes.
  - `read_curriculum_plan_release` reports whether each imported course is ready, what blocks it, and whether its latest review covers its current content.
  - `review_curriculum_plan_course` records an approval or rejection bound to a digest of the course's structure and files. Changed content is a conflict; a course that is not ready cannot be approved.
  - The 0180 publication guard now allows a ready course whose latest review approves its current content. It locks the import, so content cannot load while a course is being published.
  - `read_curriculum_plan_file` lets a reviewer open a loaded file. Before, only its uploader could.
  - Once a course of a plan is published, the import still reads correctly and later content reaches only the remaining drafts.
  - `publish_curriculum` lists each file once in the manifest. A course that used one file in two activities could not be published before.
  - `review_curriculum` refuses a claim that imitates an import review.
- **API.** `reviewCurriculumPlanCourse` and `createCurriculumPlanFileDownload`. `getCurriculumPlanImport` returns a `release` for each course and no longer returns `publicationAuthorized`, which was always false. The unregistered readiness projection was removed.
- **Web.** The Import curriculum plan step shows each course's release status and blockers, opens loaded files, and offers approve, reject and publish.

## Verification

- `scenarios/curriculum_plan_release.sql` runs as the application role: blocked and stale approvals, an ordinary and a forged review, a second reviewer, replay and conflict, content loaded after approval, lapsed rights, publication and its manifest, later loading into the remaining draft, the importer approving their own course, and denied organizations and workspaces.
- `apps/api/tests/integration/curriculum-plan-import.test.ts` takes a synthetic two-course plan over HTTP from upload to a published course.
- `apps/api/tests/curriculum-plan.test.ts` and `apps/web/tests/curriculum-plan-import.test.tsx` cover the release view and the screen.
- There is no local PostgreSQL, so the scenario and the integration test run in CI only. The browser regression has no private storage, so it does not upload or release a plan.

## Remaining work

- 0182 is not applied to primary; that needs the owner's authorization. Apply it before the API release that reads it: until then that API cannot open an import. The API deployed before it is unaffected.
- Later plan revisions, replacing loaded content, export, and content kinds other than reading and video.

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Curriculum plan import](2026-12-23-curriculum-plan-import.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
