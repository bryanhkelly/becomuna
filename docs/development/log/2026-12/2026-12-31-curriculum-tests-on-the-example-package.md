# Curriculum tests on the example package

Date: 2026-12-31. The product owner directed: "replace the older fixture tests too".

## Meaningful changes

- **Database scenarios.** Five scenarios that built organizations, people and files in SQL are gone (`curriculum_plan_import`, `_release`, `_content_kinds`, `_discard` and `class_curriculum_order`). `scenarios/curriculum_plan_boundaries.sql` keeps what the API cannot show, the privileges and content-kind rules, and creates no rows.
- **API tests.** `curriculum-plan-import`, `curriculum-plan-usage` and `organization-curriculum` run on `scripts/shcu/curriculum/example-air-quality`, with sites, roles, launch approval, files, reviews and classes made through the API. Direct writes fell from 6 to 1 in `organization-curriculum`; `curriculum-plan-import` stays at 2.
- **Unit and web tests.** `curriculum-plan.test.ts` and `curriculum-plan-import.test.tsx` derive their plans from the same package.
- **Shared helpers.** `support/curriculum-package.ts` holds the package, its two-course variation, in-memory storage and an author's steps. `support/builders.ts` gained `foundSite`, `approveLaunch` and `giveOrganizationRole`.

Two gaps noted earlier are now covered: another organization cannot carry files into a revision, and an older draft is not published once a later revision is imported.

## Migration numbers

Main had used 0275 to 0280 for other work, already applied to primary up to 0279. The four curriculum migrations, applied nowhere, are now `0281-curriculum-import-discard`, `0282-class-curriculum-order`, `0283-lesson-links-and-plans` and `0284-curriculum-plan-revisions`. Their SQL is unchanged and they replace no function that 0275 to 0280 define. The ids are claimed only on this branch until the coordinator accepts them.

## Direct writes that remain

The product has no operation for these, so the tests write them: withdrawing instruction rights, losing a link between a file and its activity, and appointing a platform operator.

## Refusals no longer asserted

- A plan or batch whose stated digest differs from its stored file. The API reads the digest itself, and `curriculum-plan.test.ts` covers a mismatch before any write.
- A batch loading after a course's import mapping row was deleted. No operation deletes one, and the whole-batch refusal is asserted for wrong types, kinds, places and origins.

## Verification

- API unit tests (499) and web tests (750) passed on the branch merged with main at `1fd25bca`.
- The three rewritten integration tests passed on a disposable local PostgreSQL 16, as did the full database scenario suite.
- Not exercised: the browser journey, `verify` and `browser-regression` in CI, primary, or any deployment.

## Remaining work

- Other areas still have tests that build their own data. They were not changed.
- `scenarios/core.sql` and the API seed remain the base that every suite shares.

## References

- [Test architecture](../../../engineering/TEST-ARCHITECTURE-STANDARD.md)
- [Packages and revisions](2026-12-31-curriculum-packages-and-revisions.md)
