# WS-07: Communications integration and execution evidence

## Source and environment

- Starting accepted baseline: `17ea6f92acbdd8d2b318409eedbd89d50bfb3966`, green verify [47188634368](https://github.com/bryanhkelly/becomuna/actions/runs/47188634368) (December 3, 2026).
- Observed latest main before domain development: `40f0ca003f85ccb2f3181d64ba979d52c10f8bf7`. Concurrent WS-03/04/05/06/08 integration continues. No exclusive main ownership is assumed.
- Domain source commits: `9bb8e12` repository, `c9fe031` service, `d3651be` routes, `423d86a` policy, `72a8043` policy tests. SQL candidate: `4b01c92`. All written to main through GitHub API.
- Proposed, **unapplied** SQL: [notification-command-candidate.sql](notification-command-candidate.sql). WS-00 owner integration request: [#10](https://github.com/bryanhkelly/becomuna/issues/10).
- No primary Neon role, database, migration manifest, generated SDK, or shared route registration was changed by WS-07. **No WS-07 HTTP/SDK/Neon persisted execution has occurred.** A candidate SQL file is not a migration.
- Verify run [47197552495](https://github.com/bryanhkelly/becomuna/actions/runs/47197552495) failed on unrelated `apps/api/tests/learning-pagination.test.ts` ESLint `require-await`, not on WS-07 module code. Newer exact-main verification must be rerun after coordinated integration.

## Operation and capability evidence

| ID            | Business operation                                                   | Persona                      | Resource and DB boundary                                                                              | Operation ID / method                                                                                    | Status                                              | Failure and verification required                                                                                                     |
| ------------- | -------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| ws-07-CAP-001 | List own notification feed                                           | Signed person                | `my_notifications`, actor-only                                                                        | `listMyNotifications` GET `/api/v1/me/notifications`                                                     | Domain source committed; unregistered/unexecuted    | 401, 404 concealed; own stable pagination, unrelated actor cannot read                                                                |
| ws-07-CAP-002 | Materialize booked conference notification intent                    | Actual booker                | `enqueue_conference_booking_notification`, validated booked state                                     | `enqueueConferenceBookingNotification` POST `/api/v1/conference-bookings/:bookingId/notification-intent` | Domain source committed; SQL candidate unintegrated | Cancelled booking 422, unrelated actor 404, duplicate deterministic ID one row, conflicting ID 409                                    |
| ws-07-CAP-003 | Mark own feed notification read                                      | Signed recipient             | `mark_my_notification_read`, actor-only                                                               | `markMyNotificationRead` POST `/api/v1/me/notifications/:notificationId/read`                            | Domain source committed; SQL candidate unintegrated | Foreign recipient 404, idempotent read replay                                                                                         |
| ws-07-CAP-004 | Consent/suppression/provider decision                                | Delivery worker / org sender | `policy.ts`, transactional persisted decisions not yet integrated                                     | No public operation                                                                                      | Pure policy committed; unexecuted DB flow           | Sender verification and current preference, consent, destination suppression checked at delivery; ambiguous receipt and retry blocked |
| ws-07-CAP-005 | Interest capture, prospects, recruitment, invitations and conversion | Public/staff/registrar       | Canonical prospects + WS-01 identity and WS-02 enrollment                                             | Not implemented                                                                                          | Blocked / independent design seam                   | Explicit public purpose token, immutable consent evidence, authorized organization scope, replay                                      |
| ws-07-CAP-006 | Sender/template, list/segment, campaign snapshot/send/reconcile      | Org sender                   | Existing sender_identities, campaigns, campaign_recipients, campaign_deliveries, contact_suppressions | Not implemented                                                                                          | Pending typed DB command integration                | No verified sender assertion without provider verification; no real sends                                                             |
| ws-07-CAP-007 | Surveys, branching, confidential/anonymous response, aggregate       | Staff/respondent             | Survey definitions/versions/campaigns/invitations/responses and WS-09 disclosure                      | Not implemented                                                                                          | Pending isolated scoped DB contract                 | No anonymous identity linkage, no small-cell leakage, no authorized export yet                                                        |
| ws-07-CAP-008 | Assurance task/evidence and Classroom Connect delivery               | WS-06/05 owners and WS-07    | Consumer-only; no duplicate task/conference implementation                                            | Not implemented                                                                                          | Owner contract dependency                           | Restricted notes never in external payload                                                                                            |

## Scenario register and status

- **WS07-02**, actual booking event, notification intent, duplicate/retry/cancel: code drafted, **not executed** by canonical HTTP/SDK; pending WS-00 integration, real booking event producer, isolation test and independent SQL readback.
- **API-E2E-09 / WS07-01**, interest/invite, freeze/send, unsubscribe and delivery receipt: **not executed**, sender/campaign/consent commands missing.
- **API-E2E-14 / WS07-03**, survey publish/invite/respond/aggregate: **not executed**, WS-09 small-cell disclosure policy unavailable.
- **WS07-04**, assurance task review and close: **not executed**, WS-06 task public contract needed.
- Two-tenant, same-tenant unrelated actor, transaction-rollback and pooled-state assertions: **not executed** for WS-07.
- PG18 fresh/upgrade equivalence, 16 DB scenarios, four races, SDK generation/drift, independent Neon HTTP/SQL, external provider sandbox: **not executed for this source revision**. No provider credential has been used and no receipt has been fabricated.

## Actual existing contracts and legacy disposition

- WS-01 owns `listChannelChoices` and `setChannelChoice`, plus invitations and guardian authority. Consume rather than duplicate. WS-05 owns real conference booking state; WS-07 may only materialize a notification from its validated business event. WS-06 owns tasks and publication. WS-09 owns cross-domain disclosure and metrics.
- CAN OS `cfd7346` `src/domain/campaign-policy.ts` included four-attempt, 20-hour retry limits and tracked ambiguous provider outcomes; those decision semantics were recast in `communications/policy.ts` and tests. No claim of full legacy parity.
- CAN OS `cfd7346` `src/domain/campaign-unsubscribe.ts` used a POST-only RFC 8058 one-click request validation. Safe public unsubscribe still needs a purpose-bound token and durable suppression command; not reintroduced prematurely.
- CAN OS current code-search references `apps/api/src/campaign.controller.ts`, `src/modules/communication/campaign-store.server.ts`, and `src/modules/operations/class-survey-campaigns.server.ts`; no blanket parity claim until both requested historical revisions are reconciled.

## Downstream consumer contract and facts for WS-09

- Notification identity: `notificationId`, `personId` (restricted), booking/source aggregate ID, kind, createdAt, state. A queued/feed notification is **not** evidence of provider acceptance/delivery.
- Delivery sources (once implemented): notification ID, channel, sender scope, consent/policy version, suppression reason, attempt/receipt timestamps, provider signed event ID, revision/correction. Audit/analytics must not carry PII, private conference notes or anonymous survey identity links.
- Notification API collection `{ items, nextCursor }`, 1–99 requested page size; route ID/name contract above is proposed until generated from combined source. The list ordering is unique `notifications.id`.
- WS-05/04 should publish actual domain event identity, recipient authority, occurrence/version and cancellation lineage; WS-07 cannot infer booking/assignment decisions from a generic client payload.

## Isolated PG18 evidence (after source candidate revision)

- Isolated Neon branch: `br-nameless-darkness-beiq3alw` / `ws07-notification-isolated-20261203`, derived from primary but never the primary branch itself. Candidate applied as three functions and six privilege statements, **without adding migration ledger rows**. Fixed search paths and function execution grants independently checked.
- A runtime-role query with no actor was rejected (`42501`). Synthetic actor `10000000-0000-4000-8000-000000001001` saw only notification `70070000-0000-4000-8000-000000000001`; actor `...1002` only `...0002`; actor `...1003` none. Actor `...1001` could not mark `...0002` read and the record remained unchanged.
- Actor `...1001` successfully marked its own `...0001` read through `becomuna_auth.mark_my_notification_read` under the restricted runtime role; independently read back `state = read`.
- Attempt to materialize notification `70070000-0000-4000-8000-000000000099` for nonexistent conference booking `...9999` returned `42501` and independent readback showed zero created records.
- These are isolated **direct SQL contract checks** with synthetic fixture bootstrap, not business journeys through canonical HTTP/SDK. Positive booking event emission and idempotent enqueue still await real booking fixtures and WS-00 API integration.

## Blockers

- `WS07-DB-01` — owner WS-00 + WS-07; dependency restricted SQL function review, forward migration allocation and actor/security tests; attempted candidate `4b01c92`; affected CAP-001–003; independent service/route/policy code committed; remaining migration, registration, SDK, database execution and receipts.
- `WS07-EVENT-02` — owner WS-05 / WS-04; dependency real booking/release event/public composition; attempted current bookings contract inspection; affected automatic WS07-02; independent booking-specific intent command implemented; remaining canonical producer invocation and cancellation invalidation.
- `WS07-CAMPAIGN-03` — owner WS-07 + WS-00; dependency consent/sender verification and scoped CRM/campaign DB contracts; attempted legacy and model inspection; affected API-E2E-09; independent suppression/retry policy added; remaining all end-to-end operations.
- `WS07-SURVEY-04` — owner WS-07 + WS-09; dependency response-mode identity privacy and disclosure contract; attempted schema inspection; affected API-E2E-14; no unsafe export written; remaining survey lifecycle and tests.
- `WS07-TASK-05` — owner WS-06; dependency canonical task/evidence public contract; affected WS07-04; no duplicate workflow engine; remaining consumer integration.

**Acceptance:** NOT complete. No WS-07 capability is marked executed/verified merely because source was committed or a historical CI run was green.
