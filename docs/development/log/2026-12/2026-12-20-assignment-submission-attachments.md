# December 20, 2026 — Learner assignment submission attachments

The product owner reported that a learner could not submit an assignment with an attachment. The web began the upload with the assignment's `assignmentRevisionId`, completed it and submitted it without activating it. The database refuses both steps for a learner:

- `require_file_upload_actor` sends an `assignment_revision_id` purpose to `require_learning_staff`, so the learner's upload was refused when it began.
- `submit_assignment_with_files` accepts only uploads bound to the learner's recipient (`recipient_id`), verified and activated (`activated_asset_id = id`, which means malware-scanned).

No API or database change was needed. The learner's `GET /api/v1/classes/{classId}/assignments` already returns the recipient as `items[].id`, and the API path with `recipientId` already worked.

## Meaningful changes

- **Web.** A new shared helper `apps/web/src/lib/document-upload.ts` (`uploadDocument`) begins an upload with an explicit purpose, transfers the bytes, verifies them and, with `scans: true`, activates the upload. The class assignments panel uses it with `purpose: { recipientId: assignment.id }` and `scans: true`. The panel's own begin, PUT and complete code is removed. The Attachment field (Brentwood `FileSelectionField`) now says the file is checked for malware before it is submitted.
- **`unwrap`** moved from `api.ts` to `api-error.ts`, and `api.ts` re-exports it. Callers do not change. This lets the helper load under the Node test runner without the Vite build configuration.
- **Integration test** (`apps/api/tests/integration/learning-journeys.test.ts`, WS-04 journey):
  - the learner reads the recipient from the class assignments read;
  - a learner batch upload with `assignmentRevisionId` is refused (404), which was the web's first step before this change;
  - a verified upload that was never activated is refused at submission (404), which was the web's last step;
  - the corrected sequence through `uploads/batch` with `recipientId`, then complete, activate and submit, succeeds. The existing teacher readback, download and persisted `submission_assets` checks cover the result.
- **Web unit tests** (`apps/web/tests/document-upload.test.ts`) cover the purpose sent, activation only when `scans` is set, a replayed verified upload that is not transferred again, and a refused transfer.

## Verification

- `learning-journeys.test.ts` passes on a disposable PostgreSQL 16 database (`BECOMUNA_DISPOSABLE=1`). It failed at the two refusal assertions before their expected status was set, which confirmed the reported failure.
- Web: `tsc`, 327 unit tests, `eslint --max-warnings 0` and `prettier --check` on the changed files pass.
- `brentwood:check`, `brentwood:test`, `brentwood:pages`, installed `brentwood:audit` (no violations) and `docs:check` pass.
- CI (`verify`, `browser-regression`) has not run on this revision.

## Remaining work

- **Scanner on main.** Main registers no runtime file scanner; only tests pass one to `createApp`. Activation answers 503 ("File scanning is unavailable") until the ClamAV scanner (`FILE_SCANNER_PROVIDER=clamav`, on the unmerged branch `claude/dazzling-keller-eebth6`, commit `8fcbba5`) reaches main and a clamd is provisioned. Until then a learner can submit text, and an attachment fails with that message rather than a refusal from the database.
- **Brentwood control.** The request named `DocumentUploadField`. No such export exists in the pinned Brentwood, so the panel keeps the existing `FileSelectionField`. The helper `uploadDocument` did not exist before this change either.
- **Browser regression.** Not extended. The regression starts the built API with no private storage (R2) and no scanner, so an attachment cannot complete there. It needs a local object store and the scanner configuration first.
- **Architecture rule.** The transfer called `fetch` in `document-upload.ts`, which `architecture:check` refuses outside `lib/api.ts`, so `verify` failed on main from `872aeaff`. The PUT now lives in `putAuthorizedUpload` (`lib/api.ts`) and `uploadDocument` receives it as `transfer`, which the unit tests replace ([edit-ended-appointments](2026-12-20-edit-ended-appointments.md)).

## References

- [Document upload](../../../../apps/web/src/lib/document-upload.ts)
- [Unit tests](../../../../apps/web/tests/document-upload.test.ts)
