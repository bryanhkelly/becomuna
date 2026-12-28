# Exact retries and no conference double-booking

Date: 2026-12-28 UTC. Product owner directed, after a review of main: "Do 2,3,4,8,9" (this entry covers 2 and 3), then "yes, take 0223 for the retry and conference fixes". Covers the conference part of [#40](https://github.com/bryanhkelly/becomuna/issues/40).

## Meaningful changes

`0223-exact-retries-and-conference-overlap` replaces four functions. The API contract does not change, and each refusal is the existing 409 `conflict`.

- `record_missing_work` and `report_thread_message` refuse a repeat whose reason or expected head differs from the original. Before, they reported success and the change was lost. An exact repeat still returns the first result.
- `create_conference_slot` refuses a slot that overlaps another scheduled slot of the same organizer, in any series. A repeating run of slots goes through the same check, and one overlap refuses the whole run.
- `book_conference` refuses a booking that overlaps another booked conference of the learner or the person booking. Siblings can share one group slot. Back-to-back conferences do not overlap, and neither does the booking that a new one replaces.
- Both conference commands take a lock for each person, so that two requests at the same time cannot both succeed.

It is release-first, because existing commands behave differently. It changes no stored row.

## Verification

- `reference-workflows.test.ts` covers changed missing-work repeats, overlapping and back-to-back slots across two series, an overlapping run, overlapping bookings with two organizers, a cancelled booking, and simultaneous slots and bookings. `private-messages.test.ts` covers repeated reports. All data is created through the API. The new cases fail without the migration and pass with it.
- On disposable PostgreSQL 16 databases, all 40 API integration test files and the database scenarios pass, and the migrated and compiled schemas agree. Lint, type, documentation, architecture and migration checks pass.
- `verify` and `browser-regression` passed on `2857e97b`. Main had moved by one register paragraph, so it was merged in as `cc720da2`. The product owner directed merging that revision without waiting for its `verify` run; `browser-regression` had passed on it.
- Applied to primary `becomuna_v1` at 2026-12-28 05:13 UTC, after its merge to main and before its API release, as the product owner directed ("Yes", then "Can you skip the full verify, checks and tests and merge and migrate"), in one transaction that checked the 222-row ledger, the `0222` row and the artifact checksum. Read back: 223 rows, the four function bodies equal to the artifact, and execute rights unchanged.
- Read-only check of primary: 222 ledger rows, and no conference slots, bookings, missing-work records or message reports, so no stored row conflicts with the new checks.

## Remaining work

- Only conferences are compared with each other. A conference that overlaps a class session or another calendar event is still accepted, so #40 stays open for the instructional calendar.
- The id was earlier reserved on `verify/family-scope-pagination-0223`, which never reached main. That work takes the next free id. `claude/tender-wozniak-reks8e` also carries a file numbered 0224.

## References

- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Request types, shared helpers and batched reads](2026-12-28-typed-requests.md)
