# Release four: messages about records, documents, related records, saved views and administrator access

Date: 2026-12-31. Base revision `b9fdba121`.

## Meaningful changes

- Primary has migrations `0274` to `0279`. `0274` followed the live API `b9fdba121`; the others only add, so they went before the release that uses them. Each file was read in full first. None changes or removes an existing row.
- `0280-administrators-highest-access` is release first and waits for this release to be live.
- The browser suite now follows wording and access this release changed on purpose: "Withdraw approval" instead of "Revoke", the shared request statuses instead of codes in brackets, a record opened before listed among the recent ones in search, and a site leader managing seats by grade.
- `0280` went to primary at 2026-12-31 03:17:09 UTC, once API release `1c265ffe5` was live, and `0281-curriculum-import-discard` at 03:17:33, before the release that uses it.

## Verification

- API integration suite at `ac24d2555`: 137 tests, none failed or skipped, and the operation evidence check passed. The commits after it change only browser scripts, the evidence gap list and records.
- Full browser suite at `34f1b7281`: 10 personas, 60 destinations, 222 persona-route checks.
- All database scenarios passed on the merged chain of 280 migrations.
- Web 742 and API 495 unit tests, lint, type checks, `migrations:check`, `docs:check`, `db:verify`, `architecture:check` and `features:check` passed.
- GitHub's `verify` failed on `1fd25bca9` at `db:apply`: `verify_schema.py` lists every approved partial index, and the two that `0278-related-records-and-history` adds to `audit_events` were missing from it. The database was right and the list is now complete. The steps the failure skipped passed locally on the corrected tree: reporting, graduation candidate, migration and seed, catalog equivalence, build, renderer, PDF, foundation and smoke.

## Remaining work

- Slice 8, end-to-end journeys across the shared capabilities.

## References

- [Administrators and site leaders](2026-12-31-administrators-highest-access.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
