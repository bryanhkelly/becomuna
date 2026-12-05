# Classroom Connect rehearsal: candidate evidence

Date: December 5, 2026. PR #80; canonical dependency issue #85.

Reference: CAN OS `docs/product/classroom-connect-release-1-2-operator.md`.
Becomuna inspected main: `2217f626556a636c18e30c474724420a581a3268`.
The existing numbered 0047 and 0049 migrations remain unchanged.

## Target and execution

- Neon project `bitter-shadow-86164679`.
- Dedicated non-primary branch `br-withered-pine-beldb1vq` (`classroom-rehearsal-acceptance-20261205`), cloned from main.
- Dedicated disposable database `becomuna_test_classroom_rehearsal`, created from the clone's schema/data template. PostgreSQL 18.7, inherited ledger tip `0050-student-care-operations`. Main branch and its database were not modified.
- Candidate SQL blob `07961f7326c8e5b02c13d36aa68e0e93366dfc42`, applied as individual CREATE/REVOKE/GRANT statements on the dedicated test target; the final two function revisions were applied after initial creation. No migration ledger row was manufactured.
- Canonical API foundation seed and instruction delivery fixtures loaded into the test database. Existing role/permission definitions in the cloned catalog required remapping 12 synthetic reference IDs to existing codes, with conflict-safe role/permission insertion; no changes to source fixtures. This is isolated candidate verification, not fresh migration equivalence.
- Restricted `becomuna_app` role used with explicit synthetic actor and workspace settings for SQL-level assertions. No native-auth or HTTP session test is claimed.
- Synthetic course/manifest/video metadata and separate live comparison occurrence are reserved `f3100000-...` fixtures. No actual file bytes, R2 upload, private signed URL consumption or browser playback were executed.

## Observed results

- Assigned staff rehearsal permitted; approved asset list and exact asset lookup each returned 1; unrelated asset returned 0.
- Learner and unrelated actor each returned false / 0 assets. Wrong organization workspace raised insufficient_privilege. Runtime could not execute private eligibility helper.
- Live comparison: authorized staff returned 1 asset; an unpaired learner returned 0. Running occurrence was rejected for rehearsal. Scheduled occurrence ID was not accepted as a live run ID.
- Independent readback of rehearsal occurrence `f3100000-0000-4000-8000-000000000004`: scheduled; actual start/end null; zero class enrollments, session participants, delivery runs, attendance records and activity releases.
- Revocation of synthetic pinned instruction grant `f3100000-0000-4000-8000-000000000014`: staff rehearsal still allowed, rehearsal and live media returned 0 assets.
- The initial SQL implementation evaluated workspace authority during a reordered join and raised an incorrect workspace denial. Resolving the exact occurrence before the workspace guard corrected it. Live path was similarly refactored to resolve exact run scope first.
- Reproducible candidate scenario: `packages/database/schema/closure/classroom-rehearsal-media-scenario.sql`. It consolidates the fixture and assertions executed in discrete transactions; the assembled file has not itself been executed as a single script.

## Promotion and remaining acceptance

File service methods and route registration function are staged in the canonical files module, but registration is intentionally withheld until the coordinated migration is promoted and the generated OpenAPI/SDK is refreshed. No rehearsal UI route is claimed. Next acceptance requires numbered migration allocation, fresh/upgrade equivalence, canonical API registration, generation, authenticated HTTP/SDK listing/download and revocation tests, authorized local playback UI in Brentwood and end-to-end browser regression. Positive paired learner playback, real storage, multi-site isolation, concurrency and full regression remain to be proven.

Shared blockers: issue #77 (native access migration absent from the canonical manifest) and existing Study Groups typecheck failures in run 47550981031. Study Groups work is owned by PRs #76 and #78; do not duplicate or overwrite. PR #80 remains unmerged; prior verified build and lint results do not establish acceptance of this revision. No primary database migration or production deployment was attempted.
