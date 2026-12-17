# Prepared primary migration sequence

**Environment ledger evidence.** The current checkpoint below is followed by historical application records; historical sequence numbers are not current allocations. The numbered manifest governs source order; query the intended target ledger read-only before planning migration. See the [consolidation checkpoint](../../engineering/CONSOLIDATION-CHECKPOINT.md) for the reviewed source baseline.

## Current verified checkpoint — December 17, 2026

Later on December 17, owner-authorized application added `0097-session-plan-facilitators` (main `05da4854`) to primary `becomuna_v1` in the same single-transaction form. Before the apply, the ledger held 96 rows with the expected digest. The artifact SHA-256 `057c05e35fb0694e2b56c21d2b0165dbefd18e7d02611e4a9d5b2b972e879798` matched main's manifest. Readback shows 97 ledger rows ending at `0097-session-plan-facilitators`. `instruction_require_session_planner` is security definer, owned by the database owner, and executable by neither `becomuna_app` nor PUBLIC. The redefined `instruction_set_session_activity_plan` and `instruction_sync_session_activity_plan` call it and are executable by `becomuna_app`, not PUBLIC. No session plan data was written.

At main `8d2d1f8e`, owner-authorized application on December 17 added `0095-calendar-event-child` and `0096-institutional-administration` to primary `becomuna_v1` (Neon branch `br-quiet-surf-bedh51zp`). Each migration ran as one Neon transaction: advisory transaction lock 847300, the wrapper's predecessor and duplicate guards, the frozen forward SQL split at statement boundaries, and the ledger insert. Local artifact SHA-256 values matched the manifest before execution and no frozen artifact was edited.

The same statement split was rehearsed first on disposable PostgreSQL 18.7: a catalog migrated by the canonical runner through 0094 and then given these transactions matched a catalog migrated by the runner through 0096, with an identical `pg_dump --schema-only` and ledger digest. A Neon rehearsal branch was refused by the project branch limit.

Readback: 96 ledger rows, ledger digest `c28db30b76b1a13a19462fd728415368` (identical to the runner-built reference), `class_sessions_event_id_key` and `interest_events_event_id_key` present, and `get_site_profile_settings`, `update_site_profile_settings`, `list_my_pending_role_assignments` and `my_calendar_range` executable by `becomuna_app` and not by PUBLIC. No snapshot was taken. This is migration and privilege evidence, not live HTTP acceptance.

## Earlier checkpoint — December 16, 2026

At main `fd162d3285488c6d5f5fd918fc1b8a076c0671ac`, primary `becomuna_v1` on Neon branch `br-quiet-surf-bedh51zp` already recorded 93 manifest entries through `0093-instruction-session-supervision-reads`. Owner-directed application at 11:14 PM Pacific on December 16 added `0094-organization-settings`. Independent readback confirmed 94/94 ledger rows, matching model digest `53c8773d513b5cf3230bfd64299c8dd278b3749dfbe0ccb5171f57b781c4d39b` and artifact digest `ffd1a3b8b13405ee61237a64ee32b153ae1a068f9e4663f70cb23df902788cf4`.

The apply used one Neon transaction with the frozen forward SQL, the wrapper's predecessor and duplicate guards, advisory transaction lock 847300, and the ledger insert. The local artifact SHA-256 matched the manifest before execution. No frozen artifact was edited. `organizations.contact_email` and `organizations.settings_timezone` are present and nullable, with `organizations_contact_email_format` and `organizations_settings_timezone_allowed`. `becomuna_auth.get_organization_settings` and `becomuna_auth.update_organization_settings` are security definer, owned by the database owner, executable by `becomuna_app`, and not executable by PUBLIC. No synthetic organization settings were written.

A new snapshot was rejected by the Neon snapshot quota. Existing snapshot `snap-broad-mode-beygztlj` was preserved. The project reports six hours of point-in-time history retention. This is migration and privilege evidence, not live HTTP acceptance. [Pull request #225](https://github.com/bryanhkelly/becomuna/pull/225) then merged to main as `15744d29916e1e0554ba164c02cc9d25ff984b98` and does not change this migration.

**Next manifest id on main:** `0108` (`0098` remains reserved). By owner direction WS-CALENDAR registered `0102-room-reservation-exclusion`, `0103-organization-events` and `0104-personal-calendar-changes` after `0101-account-session-administration`. On December 17 `0095-calendar-event-child` and `0096-institutional-administration` were integrated to main, and the owner directed `0097-session-plan-facilitators` so assigned session staff can plan their sessions.

`0113-classroom-adult-departure` (WS-CLASSROOM-CONNECT, function-only; [log](../../development/log/2026-12/2026-12-17-classroom-connect-adult-departure.md)) is in the manifest after `0104-personal-calendar-changes` by owner direction to integrate on main, after the reserved ids through `0112`. It is not applied to primary. `0108-product-activity` registered next, after `0113`, by owner direction to mount the personal activity collector; its wrapper guards on the `0113` ledger row. It is not applied to primary.

`0114-public-organization-events` (WS-CALENDAR, function-only; [log](../../development/log/2026-12/2026-12-17-calendar-download-and-public-events.md)) registered next by owner direction; its wrapper guards on the `0108-product-activity` ledger row. It is not applied to primary. The next free id is `0115`.

`0099-notification-feed` (WS-COMMUNICATIONS; [allocation](../../../packages/database/schema/closure/notification-feed-migration-allocation.md), [log](../../development/log/2026-12/2026-12-17-notification-migration-0099.md)) is in the manifest after `0114-public-organization-events` by owner direction, without waiting for LiveKit `0098`. It adds the notification feed and unread count, notification producers, guardian gradebook reads and notification email delivery, and widens `notification_deliveries.state`. It is not applied to primary.

### Pending allocation (not in manifest until forward SQL is integrated)

| Id     | Reserved for                                                                                               | Owner                                                                                | Record                                                                                                                                                     |
| ------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0098` | Native LiveKit persistence and restricted realtime commands                                                | [WS-REALTIME #212](https://github.com/bryanhkelly/becomuna/issues/212)               | [`livekit-migration-allocation.md`](../../../packages/database/schema/closure/livekit-migration-allocation.md)                                             |
| `0100` | Commerce payment worker role, provider payments and refunds, settled fulfillment, public website offerings | WS-COMMERCE                                                                          | [`2026-12-17-commerce-hosted-checkout.md`](../../development/log/2026-12/2026-12-17-commerce-hosted-checkout.md)                                           |
| `0105` | Launch source redaction and restricted review forward correction                                           | WS-LAUNCH-STUDIO ([#149](https://github.com/bryanhkelly/becomuna/issues/149))        | `closure/launch-source-redaction-candidate.sql`                                                                                                            |
| `0106` | Curriculum purchase collection and detail readback                                                         | WS-COMMERCE (marketplace)                                                            | `closure/curriculum-purchase-readback-candidate.sql`                                                                                                       |
| `0107` | Class age policy                                                                                           | WS-CLASSROOM-CONNECT                                                                 | `candidates/class-age-policy.sql`                                                                                                                          |
| `0108` | Product activity recording                                                                                 | WS-00 activity tracking ([#204](https://github.com/bryanhkelly/becomuna/issues/204)) | `forward/0108-product-activity.sql` (registered after `0113`)                                                                                              |
| `0109` | Curriculum ingestion activation: plan scaffold, plan readback, content fulfillment                         | WS-CURRICULUM-INGESTION ([#178](https://github.com/bryanhkelly/becomuna/issues/178)) | `closure/curriculum-plan-scaffold-candidate.sql`, `closure/curriculum-plan-readback-candidate.sql`, `closure/curriculum-content-fulfillment-candidate.sql` |
| `0110` | Public website class actions                                                                               | WS-LAUNCH-STUDIO                                                                     | `candidates/public-website-class-actions.sql`                                                                                                              |
| `0111` | Website template pack v2 registration (successor to `0076`)                                                | WS-LAUNCH-STUDIO M2                                                                  | No candidate yet                                                                                                                                           |
| `0112` | Launch intelligence durable job admission and artifact/source binding on `0074`                            | WS-LAUNCH-STUDIO ([#154](https://github.com/bryanhkelly/becomuna/issues/154))        | No candidate yet                                                                                                                                           |

**Batch allocation, December 17, 2026 (owner directed).** Rows `0105`–`0112` give a number to every candidate that was still waiting. The next free id is `0113`. The `0098` LiveKit scope covers `candidates/native-meeting-room-join.sql`, `candidates/native-media-worker-authority.sql` and `candidates/native-media-observations.sql`. A number is firm once its forward SQL is in `manifest.json`. Ids may register out of order, as `0100`–`0104` did: re-point the wrapper predecessor guard to the latest prior ledger row when an earlier reservation lands. If a reservation will clearly not be ready, the coordinator may swap it with a ready later one and record the swap here. No number is needed for JOINT-03 ([#64](https://github.com/bryanhkelly/becomuna/issues/64)), study groups ([#70](https://github.com/bryanhkelly/becomuna/issues/70)) or indexed learning lookups (`0075`, [#158](https://github.com/bryanhkelly/becomuna/issues/158)), because their candidate functions are already in the compiled schema. Nothing here is applied to primary without separate owner authorization.

Isolated PostgreSQL 18 verification of other native-media candidates does not register an id by itself; coordinate with WS-00 before adding a competing `0098-*` row. `0100-commerce-provider-payments` is in the manifest with a `0097` predecessor guard; its frozen wrapper is not re-pointed. A late reservation such as `0098` is appended after the latest manifest entry and its own wrapper guards that ledger row, as `0099` did after `0114`. Not applied to primary.

## Earlier December 14 checkpoint through 0073

At main `a601db1db4abcac6b10bc0ae12dd48676468c5ff`, both canonical CI jobs passed ([run 49370160337](https://github.com/bryanhkelly/becomuna/actions/runs/49370160337)). The primary `becomuna_v1` on Neon branch `br-quiet-surf-bedh51zp` now records all 73 registered manifest entries through `0073-personal-calendar-operations`. Independent post-commit readback on December 14 at 19:42:24 UTC confirmed 73/73 matching version, model and artifact hashes, no missing/extra entries and zero discrepancies.

Owner-directed continuation advanced primary from 0070 to 0073 in one atomic Neon transaction, using the exact registered forward SQL, original wrapper predecessor and duplicate guards, ledger inserts and advisory transaction lock 847300. All three artifact SHA-256 digests were verified server-side before execution. The canonical Node/psql transport was unavailable; no frozen artifact was edited. The preflight confirmed the expected 70-row ledger, target database and no partially installed columns. The new backup snapshot request in the preceding rollout checkpoint was rejected by the Neon snapshot quota; existing backups and branches were preserved. The project reports six hours of point-in-time history retention; no restore was attempted.

- 0071 curriculum marketplace: [PR #139](https://github.com/bryanhkelly/becomuna/pull/139), merged as `92510cf53062642462af34a8abbec8f9740ffd3b`.
- 0072 staff invitation withdrawal: [PR #138](https://github.com/bryanhkelly/becomuna/pull/138), merged as `dcd2a8b8a37b0a2e4ef6adad25007dcc061d877e`.
- 0073 personal calendar operations: [PR #143](https://github.com/bryanhkelly/becomuna/pull/143), merged as `a601db1db4abcac6b10bc0ae12dd48676468c5ff`.

Independent catalog readback confirmed all 16 new columns, three curriculum integrity triggers, 27 intended executable command signatures with no PUBLIC execute, four private helper denials, and no direct application writes on seven affected tables. The single preexisting invitation remains unbound and unwithdrawn. No synthetic business transactions were performed on primary. The coordination issue records separate owner merge approvals without submitted independent reviews; do not represent that review gate as completed.

This is canonical migration and installed-authorization evidence, not production deployment or live HTTP acceptance. Paid marketplace SDK acceptance passed in draft [PR #144](https://github.com/bryanhkelly/becomuna/pull/144), [run 49351659348](https://github.com/bryanhkelly/becomuna/actions/runs/49351659348); reconcile against current main and independently accept before merging. No live payments or payouts were activated. Coordinate the next unused migration number through [issue #119](https://github.com/bryanhkelly/becomuna/issues/119).

## Earlier December 14 checkpoint through 0070

At main `609178d3d9531f463d339bb3cc1560df0548b08d`, the primary `becomuna_v1` on Neon branch `br-quiet-surf-bedh51zp` records all 70 registered manifest versions through `0070-operational-scorecard`. Independent read-only reconciliation on December 14 returned 70/70 matching version, model and artifact hashes, zero missing/extra entries and zero discrepancies. The canonical main verify and browser-regression jobs passed ([run 49276237784](https://github.com/bryanhkelly/becomuna/actions/runs/49276237784)). This is migration/ledger evidence, not live HTTP or production release acceptance.

Owner-authorized primary application advanced 0065 to 0070 on December 14 at 11:32:45 UTC. The five frozen artifacts (0066 generation execution accounting, 0067 knowledge production, 0068 Launch foundation, 0069 site operational lifecycle and 0070 operational scorecard) were SHA-256 checked and executed atomically with wrapper predecessor/duplicate guards, ledger inserts and advisory lock 847300. Local Node/psql transport was unavailable; Neon transaction transport preserved the canonical SQL and guards. New snapshot and isolated branch requests were rejected by quota; existing backups and branches were not deleted. Restore backup capacity before further rollout when possible.

## Historical sequence through 0019

Primary `becomuna_v1` (`br-quiet-surf-bedh51zp`) is ledger-verified through `0019-funding-index-alignment`. Owner-authorized application of `0010`–`0019` completed on December 4, 2026 at 04:25 AM Pacific. This file preserves the frozen forward sequence and its execution evidence.

For future applies, use the existing runner on explicit owner instruction, with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1` and `MIGRATION_DATABASE_URL` pointed at the approved target. Do not edit an artifact after it is recorded. Isolated branch `br-odd-paper-bezg6tnb` and primary now both record `0010` through `0019`.

| Order | Version                          | Forward artifact SHA-256                                           |
| ----- | -------------------------------- | ------------------------------------------------------------------ |
| 10    | `0010-commerce`                  | `6d8e3d1840a5a6e07276d829bdd5621fa455691cb8a7cf2dc6d4b899990ba470` |
| 11    | `0011-ws04-learning`             | `70db9b97dc192df65a88ac3658c0558d81e0b861fac1b00082f0ee14fd7a4327` |
| 12    | `0012-communications`            | `597141fa7a7c048eb6fc2dcd2c0ff31df93f75399deaaea54b241e520069f041` |
| 13    | `0013-ws05-conference-lifecycle` | `1556551e0f5377e118f4bfe237a01107480dbce91873f52453df56183d4bd78c` |
| 14    | `0014-instruction-delivery`      | `68eb760a7f516a9da1c996e06d4d6b98ae0013bd1486cf26c39c8dd356833d5a` |
| 15    | `0015-ws06-launch`               | `48f9fab1cd670ceb4a34231e01e12aecee246b639acd20fb91f2193389df1204` |
| 16    | `0016-phase02-closure`           | `656d351b41d1118d0991dac64750d6307c62339a6c4b497af21f43f057a3ee83` |
| 17    | `0017-claim-consent-bind`        | `6a582266c5fbb24abb00729e5bdc2f19158e6b078dfa50d9e7e90bd160f5d1b4` |
| 18    | `0018-integrity-closure`         | `ce1017fcb80d245d05ddb2fc005b615568007dcfe17e4c754b811b89cd3d1ad4` |
| 19    | `0019-funding-index-alignment`   | `6d4df041957f0b81425b7eed0520ea98a9489b9c406ffc96ffb523e5296cf10a` |

The manifest in `packages/database/schema/migrations/manifest.json` is authoritative for every checksum. The runner refuses a mismatch. The next unused id after this sequence is `0020`. `0019` drops the partial funding index that `0018` created, because that index is not in the logical model. The disbursement function still rejects a second settlement.

Prior documents called the `0010`–`0017` deferral owner-approved. This pass does not treat that wording as a new authorization to mutate primary, and it does not apply `0018` or `0019` there.

## December 4, 2026 primary application evidence

- Source revision: `1ca5be9a36bfce753d2f0b54c3b427eb55318ae2`; manifest unchanged.
- The owner's explicit request authorized the outstanding migrations. The local Node/psql runner could not be invoked because PostgreSQL CLI and direct network access were unavailable. The existing Neon connector executed the exact frozen forward SQL and existing wrapper ledger guards, one transaction per migration, with server-side SHA-256 verification, advisory transaction lock `847300`, and in-transaction ledger insertion and readback. This is a transport deviation from the Node runner, not a new migration mechanism or a modification of any artifact. An initial transport checksum mismatch rolled back before application; the corrected transport applied the unchanged artifact.
- Primary ledger: 19/19 matching model and schema digests; first nine entries and timestamps unchanged. `0010` applied at 12:24:21 UTC; `0019` at 12:25:08 UTC. No new backup branch could be created because Neon reported the branch quota exceeded; existing branches were preserved.
- Independent primary/isolated catalog comparison: identical hashes for 401 tables/relations, 3,017 columns, 4,915 constraints, 1,736 indexes, 601 routines, 48 triggers, 38 policies, table ACLs and routine ACLs. PostgreSQL 18.7 on both branches. No catalog differences in those categories.
- Runtime has no direct table privileges; application role reads 38 tables and writes none directly. Neither role bypasses RLS. Owner bypass remains unchanged.
- Database migration alignment is complete; primary HTTP/SDK end-to-end acceptance and permanent synthetic ecosystem establishment are separate pending work. Next unused migration ID: `0020`.

## Subsequent file-platform migration evidence

Primary applied 0020 at 13:34:12 UTC, 0021 at 14:04:11 UTC and 0022 at
14:21:13 UTC on December 4, 2026. On independent readback after the maintenance
merge, primary recorded 22/22 matching manifest entries and isolated branch
`br-cool-salad-begljlym` recorded 24/24. No checksum discrepancies were found.
Migrations 0023 and 0024 are merged and isolated-verified but not applied to
primary; apply in order only on explicit owner instruction. The next unused
migration ID is 0025. The canonical manifest remains authoritative.

## December 4, 2026 operational baseline alignment

Owner-authorized integration and migration pass completed on December 4, 2026,
at 6:14 PM Pacific (December 5, 02:14 UTC). The primary
`becomuna_v1` on `br-quiet-surf-bedh51zp` advanced from `0022` through
`0035-operational-closure`. The isolated acceptance database on
`br-cool-salad-begljlym` first advanced from `0032` through `0035`.
The canonical manifest was pinned to main commit
`cd458b7be9e21858bd1468e2139bdafce2c9f020`. The previously accepted
`0034` baseline verify run `47440030487` and exact `0035` main verify run
`47465678019` both succeeded before the corresponding primary applies.

The existing forward SQL and migration-wrapper predecessor guards were executed
through the Neon connector, one transaction per version, with server-side
SHA-256 verification of the exact artifact, advisory transaction lock
`847300`, ledger insertion and readback. This is the same transport deviation
documented above; the local Node/psql runner was not invoked. All 35 ledger
entries on primary and isolated match the canonical manifest with zero
discrepancies. The original 22 primary ledger entries were preserved.
The first new migration applied at 02:13:12 UTC and the last at 02:14:31 UTC.
A new backup branch was not created; existing isolated branches were preserved.

Independent read-only PostgreSQL 18.7 catalog fingerprints match across primary
and isolated in all eight compared categories: 417 relations (including views
and the migration ledger), 3,213 columns, 5,230 constraints, 1,850 indexes,
669 functions, 93 triggers, 38 policies and one view. Function and relation
fingerprints include ACLs. These are catalog and ledger checks, not a new
primary HTTP/SDK or business-transaction acceptance run.

No reporting candidate SQL was applied to primary. Reporting PR #45 must
complete its own canonical model, numbered migration and acceptance before
reporting deployment. At the recorded baseline, the next unused migration
slot is `0036`; allocation must be coordinated with the reporting integration
owner.

## Reporting foundation migration evidence

After full PR verification run [47467309920](https://github.com/bryanhkelly/becomuna/actions/runs/47467309920) passed, PR #45 merged as `8803abaed242486e1cd89b9d3df9ac591f5357d3`. The merge differed from the verified PR head only in migration evidence documentation. Primary `becomuna_v1` advanced from `0035` to `0036-reporting-foundation` at 02:31:35 UTC on December 5, 2026 (6:31 PM Pacific on December 4).

The 117 forward statements ran in one Neon transaction, with the canonical predecessor guard, server-side artifact SHA-256 verification, advisory transaction lock and ledger readback. All prior 35 ledger rows were preserved; primary and isolated acceptance now match all 36 manifest entries. Five public metric catalog fingerprints and eight private reporting catalog fingerprints match between databases. Both application and API runtime roles have no access to the reporting schema or four public metric tables. The primary readback confirmed 22 definitions and versions, seven private tables, 18 current source facts and zero captured observations. No reporting test fixtures were written to primary.

This is database foundation acceptance only, not reporting API or external disclosure acceptance. The post-merge main verify run [47468031152](https://github.com/bryanhkelly/becomuna/actions/runs/47468031152) was still in progress at readback. The next unused migration ID is `0037`; coordinate allocation before use.
