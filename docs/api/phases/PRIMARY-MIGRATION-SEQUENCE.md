# Prepared primary migration sequence

**Environment ledger evidence.** The current checkpoint below is followed by historical application records; historical sequence numbers are not current allocations. The numbered manifest governs source order; query the intended target ledger read-only before planning migration. See the [consolidation checkpoint](../../engineering/CONSOLIDATION-CHECKPOINT.md) for the reviewed source baseline.

## Current verified checkpoint — December 17, 2026

Owner-authorized primary application of `0119`–`0123` on main `3270d86f` completed successfully. Primary `becomuna_v1` on branch `br-quiet-surf-bedh51zp` now records **123 migrations**, ending at `0123-learning-workspace-reads`. All 123 version, model and schema digests exactly match the manifest. The ledger digest is `2f438ba4ce45ea38cf1f7976a8e9d6ed` (MD5 of comma-delimited version|model|schema rows in version order). The 45 function definitions and ACLs changed by the five applied migrations match the rehearsed production clone; the restricted runtime readback passed. The deployed API reports database ready and identity configured. See [the 0119–0123 application and verification log](../../development/log/2026-12/2026-12-17-primary-0119-0123.md). Historical allocation statements below are superseded by this verified checkpoint.

## Historical checkpoint — earlier December 17, 2026

Coordination reset read-only verification, December 17: primary `becomuna_v1` (Neon branch `br-quiet-surf-bedh51zp`) holds 106 ledger rows, `0001-v047` through `0106-notification-feed`, last applied 14:09:42 UTC. The MD5 digest of every `version:schema_sha256:model_sha256` row in version order is `744c85eb10df43d9564842f1b90ef24e`, identical to the same digest computed from the manifest at main `5df2701774c04beea8a76dc95159982e4c2dc4e9`. So the reconciled suffix `0098`–`0106` is applied with matching checksums. The product owner confirmed on December 17 that they authorized that application. The catalog and privilege readback below completes that verification.

**Catalog and privilege readback, December 17.** A read-only fingerprint of `public` and `becomuna_auth` on primary was compared with a disposable database migrated by the canonical runner from main `167234f5` through `0106` (PostgreSQL 16.15; primary runs 18.7). Fingerprints are normalized only for the owning role's name and sorted with the `C` collation. Identical on both sides:

- all 893 non-extension functions: source, security definer, `search_path` configuration, volatility, result type and ACL;
- 38 row-level security policies: command, permissiveness, roles and expressions;
- 141 triggers;
- 2,041 indexes;
- the structure of all 447 relations: kind, columns, types, nullability, RLS enabled and forced;
- 3,167 constraints. PostgreSQL 18 additionally lists NOT NULL constraints in `pg_constraint`; those are compared through column nullability.

All 447 relation ACLs match after one version normalization: PostgreSQL 17+ adds the owner's MAINTAIN privilege (`arwdDxtm` versus `arwdDxt`). The digest of the per-relation ACL list is `d3fed52abc2a77b8968a2925a568ee3c` on both sides.

**Differences.** Primary grants `USAGE` on schema `becomuna_auth` to `becomuna_api_runtime` in addition to the migrated grants. That role is provisioned by deployment, not migrations, and the grant is consistent with its purpose. Role attributes are as provisioned:

- `becomuna_app` and the four worker roles are `NOLOGIN NOINHERIT NOBYPASSRLS`;
- `becomuna_api_runtime` is `LOGIN NOBYPASSRLS`, a member of `becomuna_app`.

**Finding — resolved December 17.** Primary's `becomuna_api_runtime` has `INHERIT`. Every disposable and CI environment creates it `NOINHERIT`, so the runtime connection holds `becomuna_app` privileges before the common transaction's `SET LOCAL ROLE`. RLS still applies, but this is looser than the verified design. `ALTER ROLE becomuna_api_runtime NOINHERIT` was applied on December 17 on the owner's instruction, after verifying that its only membership (`becomuna_app`) was already `inherit=false, set=true`, so effective privileges are unchanged; see [the 0107 apply and runtime role log](../../development/log/2026-12/2026-12-17-primary-0107-apply-and-runtime-noinherit.md).

This is catalog and privilege evidence for the applied sequence, not live HTTP acceptance.

Later on December 17, owner-authorized application added `0097-session-plan-facilitators` (main `05da4854`) to primary `becomuna_v1` in the same single-transaction form. Before the apply, the ledger held 96 rows with the expected digest. The artifact SHA-256 `057c05e35fb0694e2b56c21d2b0165dbefd18e7d02611e4a9d5b2b972e879798` matched main's manifest. Readback shows 97 ledger rows ending at `0097-session-plan-facilitators`. `instruction_require_session_planner` is security definer, owned by the database owner, and executable by neither `becomuna_app` nor PUBLIC. The redefined `instruction_set_session_activity_plan` and `instruction_sync_session_activity_plan` call it and are executable by `becomuna_app`, not PUBLIC. No session plan data was written.

At main `8d2d1f8e`, owner-authorized application on December 17 added `0095-calendar-event-child` and `0096-institutional-administration` to primary `becomuna_v1` (Neon branch `br-quiet-surf-bedh51zp`). Each migration ran as one Neon transaction: advisory transaction lock 847300, the wrapper's predecessor and duplicate guards, the frozen forward SQL split at statement boundaries, and the ledger insert. Local artifact SHA-256 values matched the manifest before execution and no frozen artifact was edited.

The same statement split was rehearsed first on disposable PostgreSQL 18.7: a catalog migrated by the canonical runner through 0094 and then given these transactions matched a catalog migrated by the runner through 0096, with an identical `pg_dump --schema-only` and ledger digest. A Neon rehearsal branch was refused by the project branch limit.

Readback: 96 ledger rows, ledger digest `c28db30b76b1a13a19462fd728415368` (identical to the runner-built reference), `class_sessions_event_id_key` and `interest_events_event_id_key` present, and `get_site_profile_settings`, `update_site_profile_settings`, `list_my_pending_role_assignments` and `my_calendar_range` executable by `becomuna_app` and not by PUBLIC. No snapshot was taken. This is migration and privilege evidence, not live HTTP acceptance.

## Earlier checkpoint — December 16, 2026

At main `fd162d3285488c6d5f5fd918fc1b8a076c0671ac`, primary `becomuna_v1` on Neon branch `br-quiet-surf-bedh51zp` already recorded 93 manifest entries through `0093-instruction-session-supervision-reads`. Owner-directed application at 11:14 PM Pacific on December 16 added `0094-organization-settings`. Independent readback confirmed 94/94 ledger rows, matching model digest `53c8773d513b5cf3230bfd64299c8dd278b3749dfbe0ccb5171f57b781c4d39b` and artifact digest `ffd1a3b8b13405ee61237a64ee32b153ae1a068f9e4663f70cb23df902788cf4`.

The apply used one Neon transaction with the frozen forward SQL, the wrapper's predecessor and duplicate guards, advisory transaction lock 847300, and the ledger insert. The local artifact SHA-256 matched the manifest before execution. No frozen artifact was edited. `organizations.contact_email` and `organizations.settings_timezone` are present and nullable, with `organizations_contact_email_format` and `organizations_settings_timezone_allowed`. `becomuna_auth.get_organization_settings` and `becomuna_auth.update_organization_settings` are security definer, owned by the database owner, executable by `becomuna_app`, and not executable by PUBLIC. No synthetic organization settings were written.

A new snapshot was rejected by the Neon snapshot quota. Existing snapshot `snap-broad-mode-beygztlj` was preserved. The project reports six hours of point-in-time history retention. This is migration and privilege evidence, not live HTTP acceptance. [Pull request #225](https://github.com/bryanhkelly/becomuna/pull/225) then merged to main as `15744d29916e1e0554ba164c02cc9d25ff984b98` and does not change this migration.

## Source baseline reconciliation — December 17, 2026

The production ledger was independently read at 97 rows through `0097-session-plan-facilitators`. The subsequent nine registered artifacts had not been applied to primary. Their manifest and lexical forward-file order had diverged (gaps and decreasing identifiers). The integration owner reconciles only the unapplied suffix, preserving the order required by the existing wrapper predecessor guards and preserving every forward SQL body and its SHA-256 digest. Earlier migrations are untouched. This is a source correction, not primary migration evidence.

| Prior id                              | Canonical id                          |
| ------------------------------------- | ------------------------------------- |
| `0100-commerce-provider-payments`     | `0098-commerce-provider-payments`     |
| `0101-account-session-administration` | `0099-account-session-administration` |
| `0102-room-reservation-exclusion`     | `0100-room-reservation-exclusion`     |
| `0103-organization-events`            | `0101-organization-events`            |
| `0104-personal-calendar-changes`      | `0102-personal-calendar-changes`      |
| `0113-classroom-adult-departure`      | `0103-classroom-adult-departure`      |
| `0108-product-activity`               | `0104-product-activity`               |
| `0114-public-organization-events`     | `0105-public-organization-events`     |
| `0099-notification-feed`              | `0106-notification-feed`              |

**Allocated and applied:** `0107-website-template-trusted-install` (coordination reset, product-owner directed, December 17). Applied to primary on December 17; see below.

**Allocated and applied:** `0108-website-template-install-renderer-identity` (product owner, December 17). A template pack version is identified by its pack file together with the renderer and release, and a new install retires the template's older v2 versions.

**Primary application of 0107 and 0108, December 17 (owner-authorized "Apply to primary").** Target: `becomuna_v1`, Neon project `bitter-shadow-86164679`, branch `br-quiet-surf-bedh51zp`, PostgreSQL 18.7.

- **Preflight:** 106 ledger rows ending at `0106-notification-feed`, with the model and schema digests the 0107 guard requires. Neither 0107 nor 0108 was present.
- **Transport:** the same as earlier applies. One Neon transaction per migration: advisory transaction lock 847300, the wrapper's predecessor and duplicate guards, the frozen forward SQL split at statement boundaries, and the ledger insert. Artifact SHA-256 values matched the manifest before execution.
- **Rehearsal:** the same statement lists ran on a disposable PostgreSQL 16 database that the canonical runner had migrated through 0106. The result matched a runner-built catalog through 0108: identical `pg_dump --schema-only` apart from the dump's session tokens, and an identical ledger digest.
- **0107:** the transaction was refused by its own duplicate guard. 0107 had been applied at 21:13:38 UTC, about two minutes earlier, by a separate owner-authorized session (not a transport retry), with the manifest digests; see [the 0107 apply and runtime role log](../../development/log/2026-12/2026-12-17-primary-0107-apply-and-runtime-noinherit.md). `ws06_register_installed_template_pack` and `ws06_trusted_template_release` are definition-identical (`pg_get_functiondef` MD5) to a runner-built database at 0107. `platform_operator` holds `install_website_templates`, `becomuna_app` can execute the register function, and PUBLIC cannot execute the trust check.
- **0108:** applied at 21:15:50 UTC.
- **Readback:** 108 ledger rows. The ledger digest `d03e0a895e3f90b074be8f145a1cb234` is identical to the runner reference through 0108. The register function is definition-identical to the reference, executable by `becomuna_app` and not by PUBLIC.
- No template pack is installed yet (0 v2 versions). No snapshot was taken. This is migration and privilege evidence, not live HTTP acceptance.

**Allocated and applied:** `0109-calendar-lookups` (WS-CALENDAR, December 17). It adds the `organization_event_rooms` and `personal_calendar_invitee_search` functions only, is registered in the manifest and verified on disposable databases. Applied to primary on December 17 ([log](../../development/log/2026-12/2026-12-17-primary-0109-0111.md)).

**Allocated and applied:** `0110-notification-actions` (WS-COMMUNICATIONS, product-owner directed, December 17; [log](../../development/log/2026-12/2026-12-17-notification-actions-0110.md)). Notification read, unread, dismiss and mark-all-read; missing-work grade notifications; public campaign unsubscribe. It was written as `0108` and renumbered twice as main allocated `0108` and then `0109` first; its wrapper guards the `0109-calendar-lookups` ledger row. It is registered in the manifest and verified on disposable databases. Applied to primary on December 17 ([log](../../development/log/2026-12/2026-12-17-primary-0109-0111.md)).

**Allocated and applied:** `0111-product-activity-retention` (WS-SESSION-ACTIVITY-MANAGEMENT, December 17, product-owner directed; [log](../../development/log/2026-12/2026-12-17-session-management-closeout.md)). It adds the `product_activity_events(received_at)` index, `becomuna_auth.prune_expired_product_activity` (90-day retention, run in small batches from `record_product_activity`, with no grant to the app role) and `becomuna_auth.erase_my_product_activity` (self-context erasure with one audit receipt). It was written as `0108` and renumbered as main allocated `0108` to `0110` first; its wrapper guards the `0110-notification-actions` ledger row. It is verified on disposable databases with the restricted runtime role. Applied to primary on December 17 ([log](../../development/log/2026-12/2026-12-17-primary-0109-0111.md)).

**Allocated and applied:** `0112-commerce-payment-disputes` (WS-COMMERCE, product-owner directed, December 17; [log](../../development/log/2026-12/2026-12-17-commerce-payment-disputes.md)). It adds the `payment_disputes` table, the worker-only `record_provider_dispute` command and the finance read `organization_purchase_disputes`. It was written as `0109` and renumbered as main allocated `0109` to `0111` first; its wrapper guards the `0111-product-activity-retention` ledger row. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). It is **applied to primary** (2026-12-17; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0113-commerce-payment-reconciliation` (WS-COMMERCE, product-owner directed, December 17). It adds the worker-only reads `provider_recorded_payments` and `provider_payment_health` used by the reconciliation job. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). It is **applied to primary** (2026-12-17; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0114-calendar-notifications` (WS-CALENDAR, December 17). It adds the calendar change trigger and the communications worker's reminder function, and extends the notification email purpose, title and enqueue functions. It is registered in the manifest and verified on disposable databases. It is **applied to primary** (2026-12-17; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0115-commerce-purchase-notifications` (WS-COMMERCE, product-owner directed, December 17). It adds the purchase fulfilled and refund settled notification producers (triggers on `purchase_fulfillments` and `refunds`) and replaces `notification_email_purpose` and `notification_email_title` (from 0114) with a `purchases` purpose and two titles, keeping every earlier branch. Written as 0114 and renumbered as WS-CALENDAR allocated 0114 first. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). It is **applied to primary** (2026-12-17; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0116-classroom-safe-pickup` (WS-CLASSROOM-CONNECT, product-owner directed, December 17; [log](../../development/log/2026-12/2026-12-17-classroom-connect-safe-pickup.md)). Function-only: the room roster states each learner's departure rule from the 0103 adult rule, supervising staff read a learner's verified release collectors, and direct room check-out is refused for anyone who is not a verified adult. It was written as `0109` and renumbered as main allocated `0109` to `0115` first; its wrapper guards the `0115-commerce-purchase-notifications` ledger row. It is verified on disposable databases. It is **applied to primary** (2026-12-17; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0117-public-website-time-zone` (WS-COMMERCE, product-owner directed, December 17). It adds `public_website_time_zone`, which discloses the owner organization's configured time zone (UTC when unset) for an active website on an active domain. Written as 0116 and renumbered as WS-CLASSROOM-CONNECT allocated 0116 first. It is registered in the manifest and verified on disposable databases. It is **applied to primary** (2026-12-17; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0118-commerce-deployment-seat-check` (WS-COMMERCE, product-owner directed, December 17): deployment seat check before purchase. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). It is **applied to primary** (2026-12-17; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0119-class-age-policy` (WS-CLASSROOM-CONNECT, product-owner directed, December 17; [log](../../development/log/2026-12/2026-12-17-classroom-connect-class-age-policy.md)). It adds the nullable Class fields `age_classification` (`adult_only`, `minor_only`, `all_ages`) and `authorized_pickup_required`, with a constraint that an 18+ Class never requires pickup. An enrollment trigger refuses pending or active enrollments the designation does not admit, on every enrollment path. It adds the `class_age_policy` read and the `set_class_age_policy` command, which require `write_catalog` and refuse a designation that current enrollments do not satisfy. Room departure follows the Class: a minor enrolled only in Classes designated without pickup may leave on their own. It replaces the 0116 roster, collectors read and `record_room_presence`. It was written as `0118` and renumbered as WS-COMMERCE allocated `0118` first; its wrapper guards the `0118-commerce-deployment-seat-check` ledger row. It is verified on disposable databases. It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0120-calendar-invitations-and-schedule-email` (WS-CALENDAR, product-owner directed, December 17). It sends learners and guardians calendar notices (guardians only for learners who are not adults, by the 0103 rule) and renames the `conference` email preference to `schedule`, sent unless the person opted out. Reminders go 1 day before (feed and email) and 1 hour before (feed only). Organization events get an invitee list with organizer search, invite and remove commands, and invitees read and answer them on My Calendar. It is registered in the manifest and verified on disposable databases. It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18). Written as 0118 and renumbered as main allocated 0118 and 0119 first.

**Allocated and applied:** `0121-commerce-seller-payouts` (WS-COMMERCE, product-owner directed, December 17): seller payouts through Stripe Connect. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0122-notification-channel-policy` (WS-COMMUNICATIONS, product-owner approved, December 17; [log](../../development/log/2026-12/2026-12-17-notification-channel-policy.md)). It adds `notification_class` and `notification_email_wanted`, replaces the notification email enqueue, claim and send-time checks so email follows the [notification channel standard](../../engineering/NOTIFICATION-CHANNEL-STANDARD.md), removes the email-choice requirement from conference booking confirmations, and moves the `schedule` email choices that 0120 introduced to the `alerts` choice. It was written as `0119` and renumbered after main allocated `0119` to `0121`. Its wrapper guards the `0121-commerce-seller-payouts` ledger row. It is registered in the manifest and verified on disposable databases. It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0123-learning-workspace-reads` (WS-PRODUCT-COHESION, product-owner authorized December 17; [log](../../development/log/2026-12/2026-12-17-learning-workspace-reads.md)). It adds role-specific reads over existing submissions, assignments and evaluations, with staff review attachment metadata. The wrapper guards 0122. It is registered in the manifest and was tested on disposable PostgreSQL 18. It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18). The owner-authorized application of `0119` to `0123` to primary, with its preflight, rehearsal and readback, is recorded in the [0119–0123 application log](../../development/log/2026-12/2026-12-17-primary-0119-0123.md).

**Allocated and applied:** `0124-organization-person-record` (WS-PEOPLE-LIFECYCLE-360, product-owner directed, December 17; [log](../../development/log/2026-12/2026-12-17-people-lifecycle-360.md)). Function-only: `organization_person` (one person's record across roles, guardianship, staffing, enrollment, academic standing and program profiles, under directory access and record-level reads), `organization_person_directory` (one row per person with their roles, ordered by name), `organization_person_by_email` (existing-person match before an invitation), and a redefinition of `upsert_person_operation_profile` that lets a manager correct an existing profile's display name, birth date and local identifier with an audit event. It was written as `0109` and renumbered as main allocated `0109` to `0123` first; its wrapper guards the `0123-learning-workspace-reads` ledger row. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0125-commerce-dispute-aware-payouts` (WS-COMMERCE, product-owner directed, December 18): dispute-aware seller payouts. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0126-notification-quiet-hours` (WS-COMMUNICATIONS, under the owner-approved [notification channel standard](../../engineering/NOTIFICATION-CHANNEL-STANDARD.md), December 18; [log](../../development/log/2026-12/2026-12-18-notification-quiet-hours.md)). It adds the forward-owned `notification_quiet_hours` table, `becomuna_auth.in_quiet_hours`, the person's read, save and clear functions, and replaces `claim_notification_delivery` so notification email other than `security` and `emergency` waits during a person's quiet hours. It was written as `0124` and renumbered twice after main allocated `0124` and `0125`. Its wrapper guards the `0125-commerce-dispute-aware-payouts` ledger row. It is registered in the manifest and verified on disposable databases. It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18).

**Allocated and applied:** `0127-calendar-sources-and-feeds` (WS-CALENDAR, product-owner directed, December 17). It adds teaching, conference and supervision sources to `my_calendar_range`, and the `calendar_feeds` table with create, replace and revoke commands and an anonymous token read for calendar subscription. It is registered in the manifest and verified on disposable databases. It is **applied to primary** (2026-12-18; ledger row and checksums read back 2026-12-18). Written as 0121 and renumbered as main allocated 0121 to 0126 first; its wrapper guards the `0126-notification-quiet-hours` ledger row.

**Allocated and applied:** `0128-session-security` (WS-SESSION-SECURITY, product-owner directed, December 18; [log](../../development/log/2026-12/2026-12-18-session-security-follow-ups.md)). It adds new-device sign-in alerts and administrator sign-out notices in the `security` notification class, administrator sign-out of every session, recent identity confirmation for sensitive self-service commands, an organization idle limit for unmanaged devices, per-session activity readback, a personal activity export, a governed activity identifier registry, a prune-only maintenance role and erasure on anonymization. The owner placed it at `0126` to follow `0124` and `0125`; main allocated `0126` and `0127` while it waited, so it takes the next contiguous id. Its wrapper guards the `0127-calendar-sources-and-feeds` ledger row. It is registered in the manifest, verified on disposable databases, and **applied to primary `becomuna_v1` at 2026-12-18 05:19 UTC by another session; its ledger checksums match the manifest**. A read-only check on 2026-12-18 found its tables, triggers, functions, maintenance role and 18 registered activity identifiers, and the primary ledger recording every version through 0128.

**Allocated and applied:** `0129-calendar-series-and-workspace-range` (WS-CALENDAR, product-owner directed, December 18; [log](../../development/log/2026-12/2026-12-18-calendar-series-and-workspace-range.md)). It adds repeating personal appointments stored as dated occurrences (`calendar_event_series`, `calendar_series_occurrences`), cancellation of an appointment and its following occurrences, and the server-side workspace calendar range read. Its wrapper guards the `0128-session-security` ledger row. It is verified on disposable databases and **applied to primary `becomuna_v1` at 2026-12-18 05:53 UTC on the product owner's authorization; its ledger checksums match the manifest**. The runner could not reach the Neon host from the applying session, so the same statements (runner lock, wrapper guard, forward file, ledger row) ran as one transaction through the Neon SQL interface.

**Allocated and applied:** `0130-classroom-roster-departures` (WS-CLASSROOM-CONNECT, product-owner directed, December 18; [log](../../development/log/2026-12/2026-12-18-classroom-connect-roster-departures.md)). Function-only: `instruction_supervision_block_roster` returns each learner's latest presence in the block, open or departed, so a departure stays visible on the room roster. The signature, eligibility, staff visibility and the 0119 departure rule are unchanged. It was written as `0129` and renumbered as WS-CALENDAR allocated `0129` first; its wrapper guards the `0129-calendar-series-and-workspace-range` ledger row. It is verified on disposable databases and was applied to primary on December 18 on the owner's instruction ([log](../../development/log/2026-12/2026-12-18-primary-0130.md)).

**Allocated and applied:** `0131-curriculum-purchase-readback` (WS-CURRICULUM-MARKETPLACE, product-owner directed, December 18). Function-only: registers the staged read-only `read_curriculum_purchases` command so the curriculum purchase list and detail routes can be activated. Its wrapper guards the `0130-classroom-roster-departures` ledger row. It was applied to primary on December 18 on the owner's instruction, as the prerequisite of 0132 ([log](../../development/log/2026-12/2026-12-18-primary-0131-0132.md)).

**Allocated and applied:** `0132-native-livekit-media` (WS-REALTIME, [#212](https://github.com/bryanhkelly/becomuna/issues/212), product-owner directed, December 18). Promotes the native media candidates: one native room per Class Session meeting association, server-authorized participant connections, signed provider observations and the restricted `becomuna_realtime_worker` role. Its wrapper guards the `0131-curriculum-purchase-readback` ledger row. It was applied to primary on December 18 on the owner's instruction ([log](../../development/log/2026-12/2026-12-18-primary-0131-0132.md)).

**Allocated and applied:** `0133-site-device-administration` (WS-CLASSROOM-CONNECT, product-owner directed, December 18). Site device listing, suspension and retirement, site device policy revisions, the `manage_devices` permission for organization administrators and site leaders, and device key proof at pairing. Its wrapper guards the `0132-native-livekit-media` ledger row. Applied to primary on December 18 at 08:53 UTC on the owner's instruction ([log](../../development/log/2026-12/2026-12-18-primary-0131-0134.md)).

**Allocated and applied:** `0134-curriculum-supplier-payouts` (WS-CURRICULUM-MARKETPLACE, product-owner directed, December 18: Becomuna pays suppliers). Hosted checkout for curriculum orders, automatic fulfillment and supplier payable accrual on verified payment, and supplier transfers through Stripe Connect: the seller's transfer leaves out the supplier's share, which goes to the supplier's own payout account and is reversed on refunds and lost disputes. Its wrapper guards the `0133-site-device-administration` ledger row. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). Applied to primary on December 18 at 08:56 UTC on the owner's instruction ([log](../../development/log/2026-12/2026-12-18-primary-0131-0134.md)). It replaces `provider_purchase_terms` (adds `buyer_kind`) and `organization_seller_transfers` (adds `supplier_share`) with extra columns that the current API ignores, and it only widens `record_provider_payment`, so it may be applied before the API release.

**Allocated and applied:** `0135-calendar-closures-and-due-dates` (WS-CALENDAR, product-owner directed, December 18; [log](../../development/log/2026-12/2026-12-18-calendar-closures-and-due-dates.md)). Closure days that cancel the class sessions in them, the school calendar read, closures and assignment due dates on My Calendar, the workspace calendar and the feed, and day-before due-date reminders. Its wrapper guards the `0134-curriculum-supplier-payouts` ledger row. Applied to primary `becomuna_v1` on 2026-12-18 at 09:22 UTC (product-owner authorized), in one transaction under the runner's advisory lock with the wrapper's guard; ledger model `b18ef4067c516513ed2d90eb64e67aa9bc194c7c3fcd570fb2feebb2e33e5c5c`, schema `9cb992d186d31ad677430558342666826478bf9c698c3f117d4855e2f26598a0`, matching the manifest.

**Allocated and applied:** `0136-calendar-family-office-hours-and-links` (WS-CALENDAR, product-owner directed, December 18; [log](../../development/log/2026-12/2026-12-18-calendar-family-office-hours-and-links.md)). Guardians' view of their children's class sessions and due dates on My Calendar (never for adult learners), weekly office-hours runs of conference slots, busy times for appointment invitees, and https meeting links on appointments and organization events. Its wrapper guards the `0135-calendar-closures-and-due-dates` ledger row. Applied to primary `becomuna_v1` on 2026-12-18 at 09:24 UTC (product-owner authorized), in one transaction under the runner's advisory lock with the wrapper's guard; ledger model `b18ef4067c516513ed2d90eb64e67aa9bc194c7c3fcd570fb2feebb2e33e5c5c`, schema `eb0d794649f23f37804f480719c2f3eb23a0017da09ac3bd6e2f877255442da2`, matching the manifest.

**Allocated and applied:** `0137-calendar-event-series-edits` (WS-CALENDAR, product-owner directed, December 18; [log](../../development/log/2026-12/2026-12-18-calendar-event-series-edits.md)). Repeating organization events on the 0129 series tables, and changing or cancelling an appointment or organization event series from one occurrence on. Its wrapper guards the `0136-calendar-family-office-hours-and-links` ledger row. Applied to primary `becomuna_v1` on 2026-12-18 at 09:25 UTC (product-owner authorized), in one transaction under the runner's advisory lock with the wrapper's guard; ledger model `b18ef4067c516513ed2d90eb64e67aa9bc194c7c3fcd570fb2feebb2e33e5c5c`, schema `f8f80710aa363644296fd9bf9103fe4fda76ec3deb8819cd96f2455ebc64422f`, matching the manifest.

**Allocated:** `0138-notification-digests` (WS-COMMUNICATIONS, under the owner-approved [notification channel standard](../../engineering/NOTIFICATION-CHANNEL-STANDARD.md); the product owner directed digests on December 18). Adds daily or weekly summary email for activity notifications: the forward-owned `notification_digest_schedules`, `notification_digests` and `notification_digest_items` tables, a `digested` notification delivery state, the person's read, save and clear functions, and worker functions that assemble, claim, attempt and receipt summaries through the existing notification email contract. It replaces `claim_notification_delivery` so a person's activity email waits for their summary, and `notification_email_destination` so a summary bounce or complaint refuses the address. Its wrapper guards the `0137-calendar-event-series-edits` ledger row. It is registered in the manifest and verified on disposable databases. It is **not applied to primary**. It only widens existing functions and adds tables, so it may be applied before the API release.

**Allocated:** `0139-notification-delivery-controls` (WS-COMMUNICATIONS, product owner directed December 18). Adds the missing-work command and outstanding-work read for class teachers, holds campaign email during a known recipient's quiet hours (replacing `claim_campaign_delivery`), adds one-click unsubscribe tokens and the public unsubscribe function for optional notification email and summaries, and an organization manager's read of a person's notification email deliveries. No tables. Its wrapper guards the `0138-notification-digests` ledger row. It is registered in the manifest and verified on disposable databases. It is **not applied to primary**. It replaces `claim_campaign_delivery`, which changes when campaign email is sent, so release the API first.

**Allocated:** `0140-class-announcements-and-alerts` (WS-COMMUNICATIONS, product owner directed December 18: teachers and organization administrators announce to a class; only organization administrators send urgent alerts). Adds the forward-owned `class_announcements` and `organization_alerts` tables, post, withdraw and read functions for class announcements (activity class, communications email purpose) and send and read functions for school-family alerts (emergency class: always emailed and never held for quiet hours). It replaces `notification_class`, `notification_email_purpose` and `notification_email_title` (as last defined by `0135-calendar-closures-and-due-dates`) with the two new sources. Its wrapper guards the `0139-notification-delivery-controls` ledger row. It is registered in the manifest and verified on disposable databases. It is **not applied to primary**. It only adds tables and functions and adds new sources to the notification classifiers, so it may be applied before the API release.

**Allocated:** `0141-notification-web-push` (WS-COMMUNICATIONS, product owner directed December 18: standard web push with VAPID, no third-party push service). Adds person push subscriptions, push deliveries for security, emergency, needs-attention and wanted activity notifications (never transactional; quiet hours hold all but security and emergency), worker claim, message and outcome functions, push channel choices, and escalation: needs-attention email waits fifteen minutes behind its push so reading it first skips the email (replacing `claim_notification_delivery`). Its wrapper guards the `0140-class-announcements-and-alerts` ledger row; registered in the manifest and verified on disposable databases. It is **not applied to primary**. Email waits only behind a queued push, and push needs a subscription saved through the new API, so it may be applied before the API release.

**Allocated:** `0142-person-record-depth` (WS-PEOPLE-LIFECYCLE-360, product-owner directed, December 18). Adds the person record's schedule and details reads, role end dates, offboarding with a reason, professional records with verification and expiry (organization, title, identifier, verifier and revocation columns on `professional_qualifications`), an `audit_events.object_id` index, and site and status filters with local-identifier and email search on `organization_person_directory`. It was written as `0138` and renumbered after main allocated `0138` to `0141` to the notification work; its wrapper guards the `0141-notification-web-push` ledger row. It is registered in the manifest and verified on disposable databases (fresh install, historical upgrade and compiled catalog match). It is **not applied to primary**.

**Allocated:** `0143-account-security-devices` (WS-SESSION-SECURITY, product-owner directed, December 18; [log](../../development/log/2026-12/2026-12-18-account-security-devices.md)). Links each sign-in to its device; lets a person name and forget devices and report an unrecognized sign-in, which signs out and forgets its device; adds the organization security history for administrators and registers workspace page views in the activity registry. It replaces `record_sign_in_device` and `sign_out_organization_person`, which now also write a link and audit rows. It was written as `0138` and renumbered after main allocated `0138` to `0142` first; its wrapper guards the `0142-person-record-depth` ledger row. It is **not applied to primary**; the API release comes first.

**Next manifest id:** `0144`. Pending candidates do not occupy future manifest sequence slots. Allocate the next contiguous id only once an authored artifact, predecessor guard and acceptance evidence are ready. Do not append a lower-numbered reservation or skip ahead; the compiler and the runner must execute identical order. Previous reservations and dated logs are historical evidence, superseded for allocation purposes.

| Pending candidate                                                                                                   | Owner                                                                  |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Native LiveKit persistence and restricted realtime commands (next eligible allocation, `0130` subject to readiness) | [WS-REALTIME #212](https://github.com/bryanhkelly/becomuna/issues/212) |
| Launch source redaction and restricted review correction                                                            | WS-LAUNCH-STUDIO                                                       |
| Curriculum purchase readback                                                                                        | WS-COMMERCE                                                            |
| Curriculum ingestion activation                                                                                     | WS-CURRICULUM-INGESTION                                                |
| Public website class actions                                                                                        | WS-LAUNCH-STUDIO                                                       |
| Website template pack v2 registration                                                                               | WS-LAUNCH-STUDIO                                                       |
| Launch intelligence durable job admission                                                                           | WS-LAUNCH-STUDIO                                                       |

No pending candidate is activated by this sequence reconciliation. Verify the actual target ledger, exact checksums and isolated fresh/upgrade acceptance before any separately authorized primary application.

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
