# WS-07: Communications integration and execution evidence

## Phase 03 status (2026-12-04)

Integrated on main through migration `0012-communications`. `registerCommunicationsRoutes` is wired; OpenAPI/SDK include notification/campaign/CRM/survey operations. Candidate SQL files under this folder were byte-identical to `forward/0012-communications.sql` and were removed in Phase 03D; Source comments in `0012` retain historical paths. Issue #10 disposition: internal wiring resolved; live provider transport remains deferred. Exact-head CI green: [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087).

## Recovery integration state — `copilot/ws-07`

- Branch base: latest `origin/main` `d3033542ad4a4992def99d8b121587d2ce1aef74`.
- The `communications` module is the single retained notification and campaign owner. The duplicate `notifications` and `campaigns` modules and their `ws07_*` repository calls are removed.
- Communications, CRM and survey routes are registered in the canonical Fastify app; OpenAPI and the generated SDK are current.
- Candidate restricted contracts are assembled into coordinator-allocated forward migration `0012-communications`, after `0010-commerce` and `0011-ws04-learning`; the primary ledger was not changed.
- Conference booking and cancellation are now event producers in their database transaction. A trigger atomically creates the canonical event, notification, and queued or suppressed delivery intent; no public manual notification creation operation remains.
- PLAT-01 is activated at `implemented`, not `verified`. Disposable database HTTP/SDK execution is pending because this worktree has no authorized database URL.
- Verified locally on the original domain branch: lint, API/SDK/web typecheck, schema compilation, API build, contract/SDK drift, unit tests, architecture check and non-acceptance foundation registry validation. Combined-tree verification remains a coordinator action.
- Still not claimed: public purpose-token interest capture, real provider transport/receipt, survey aggregate/export under WS-09 policy, WS-06 assurance journey, primary migration, or Neon/production HTTP execution.

## Source and environment

- Starting accepted baseline: `17ea6f92acbdd8d2b318409eedbd89d50bfb3966`, green verify [47188634368](https://github.com/bryanhkelly/becomuna/actions/runs/47188634368) (December 3, 2026).
- Observed latest main before domain development: `40f0ca003f85ccb2f3181d64ba979d52c10f8bf7`. Concurrent WS-03/04/05/06/08 integration continues. No exclusive main ownership is assumed.
- Domain source commits: `9bb8e12` repository, `c9fe031` service, `d3651be` routes, `423d86a` policy, `72a8043` policy tests. SQL candidate: `4b01c92`. All written to main through GitHub API.
- Canonical SQL: `forward/0012-communications.sql` (historical candidate paths retained in Source comments). Issue [#10](https://github.com/bryanhkelly/becomuna/issues/10) disposition recorded in Phase 03 evidence (internal wiring resolved; provider transport deferred).
- No primary Neon role, database, migration manifest, generated SDK, or shared route registration was changed by WS-07. **No WS-07 HTTP/SDK business workflow execution has occurred; isolated Neon direct-SQL contract checks have persisted synthetic records.** A candidate SQL file is not a migration.
- Verify run [47197552495](https://github.com/bryanhkelly/becomuna/actions/runs/47197552495) failed on unrelated `apps/api/tests/learning-pagination.test.ts` ESLint `require-await`, not on WS-07 module code. Newer exact-main verification must be rerun after coordinated integration.

## Operation and capability evidence

| ID            | Business operation                                                   | Persona                      | Resource and DB boundary                                                                              | Operation ID / method                                                                                    | Status                                                                      | Failure and verification required                                                                                                     |
| ------------- | -------------------------------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| ws-07-CAP-001 | List own notification feed                                           | Signed person                | `my_notifications`, actor-only                                                                        | `listMyNotifications` GET `/api/v1/me/notifications`                                                     | Integrated on main; exact-head CI green (provider transport still deferred) | 401, 404 concealed; own stable pagination, unrelated actor cannot read                                                                |
| ws-07-CAP-002 | Materialize booked conference notification intent                    | Actual booker                | `enqueue_conference_booking_notification`, validated booked state                                     | `enqueueConferenceBookingNotification` POST `/api/v1/conference-bookings/:bookingId/notification-intent` | Integrated via `0012-communications` on main                                | Cancelled booking 422, unrelated actor 404, duplicate deterministic ID one row, conflicting ID 409                                    |
| ws-07-CAP-003 | Mark own feed notification read                                      | Signed recipient             | `mark_my_notification_read`, actor-only                                                               | `markMyNotificationRead` POST `/api/v1/me/notifications/:notificationId/read`                            | Integrated via `0012-communications` on main                                | Foreign recipient 404, idempotent read replay                                                                                         |
| ws-07-CAP-004 | Consent/suppression/provider decision                                | Delivery worker / org sender | `policy.ts`, transactional persisted decisions not yet integrated                                     | No public operation                                                                                      | Pure policy committed; unexecuted DB flow                                   | Sender verification and current preference, consent, destination suppression checked at delivery; ambiguous receipt and retry blocked |
| ws-07-CAP-005 | Interest capture, prospects, recruitment, invitations and conversion | Public/staff/registrar       | Canonical prospects + WS-01 identity and WS-02 enrollment                                             | Not implemented                                                                                          | Blocked / independent design seam                                           | Explicit public purpose token, immutable consent evidence, authorized organization scope, replay                                      |
| ws-07-CAP-006 | Sender/template, list/segment, campaign snapshot/send/reconcile      | Org sender                   | Existing sender_identities, campaigns, campaign_recipients, campaign_deliveries, contact_suppressions | Not implemented                                                                                          | Pending typed DB command integration                                        | No verified sender assertion without provider verification; no real sends                                                             |
| ws-07-CAP-007 | Surveys, branching, confidential/anonymous response, aggregate       | Staff/respondent             | Survey definitions/versions/campaigns/invitations/responses and WS-09 disclosure                      | Not implemented                                                                                          | Pending isolated scoped DB contract                                         | No anonymous identity linkage, no small-cell leakage, no authorized export yet                                                        |
| ws-07-CAP-008 | Assurance task/evidence and Classroom Connect delivery               | WS-06/05 owners and WS-07    | Consumer-only; no duplicate task/conference implementation                                            | Not implemented                                                                                          | Owner contract dependency                                                   | Restricted notes never in external payload                                                                                            |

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

## Additional WS-07 execution slices (December 3, 2026)

**Environment:** PG18 isolated Neon branch `br-nameless-darkness-beiq3alw`, synthetic fixtures only, `becomuna_api_runtime` followed by `SET LOCAL ROLE becomuna_app` and transaction-local signed-session actor setting. No primary migration, provider delivery, HTTP request or generated SDK action was executed. Current SQL candidate files are not canonical applied migrations, and all `Surveys` and `Communications` Fastify handlers remain unregistered pending WS-00's shared `app.ts` integration.

### WS07-01 campaign authorization, frozen audience, cancel

- Restricted SQL candidate: `forward/0012-communications.sql` (5 functions, PUBLIC revoked, app allowed). Route/service/repository implementation: `communications/` owns `createDraftCampaign`, `listOrganizationCampaigns`, `getOrganizationCampaign`, `scheduleOrganizationCampaign`, `cancelOrganizationCampaign`. Consumer `campaignId`, `state`, `recipientCount`; provider state remains **unattempted**.
- Synthetic organization `10000000-0000-4000-8000-000000000013`; synthetic scoped manager actor `10000000-0000-4000-8000-000000001001`; unrelated actor `...1002`; verified fixture email sender `70070000-0000-4000-8000-000000001105` using `.invalid` domain. Exactly one draft `...1200` after create and exact replay; conflicting replay denied `23505`, unrelated actor denied `42501`. Two concurrent duplicate creates for `...1201` returned same ID, persisted count one.
- Consent/verified-person contact/opt-in/suppression checked at atomic snapshot. Scheduled campaign `...1200` with one frozen recipient `...1304`, provider delivery count zero; exact schedule replay returned one; changed time denied; cancellation persisted `cancelled` and replay idempotent. Preference switched to opted-out: schedule `...1202` rejected `23514` with zero inserted recipients, leaving draft; opt-in restored and the schedule then persisted one.
- Schedule `...1203` recorded one `campaign.scheduled` domain event containing exact list ID `...1305` and UTC schedule. Same replay returned one; changing list ID `...1307` rejected `23505`; event count one.
- Not executed: public interest capture, unsubscribe token, invite→account/enrollment conversion, delivery/test provider receipts, actual SDK call. WS-01/02 and verified provider delivery/WS-00 integration still required.

### WS07-02 booked conference reminder

- Four restricted notification functions in `forward/0012-communications.sql`, typed module commands; source `conference_bookings` belongs WS-05. Synthetic fixture booked conference `...1405` (operation/calendar/series/slot created by fixture SQL).
- Scoped actor enqueued notification `70070000-0000-4000-8000-000000001406` and durable `conference.booking.notification_intent` event. Exact replay one notification and one event; different ID for booked conference rejected `23505`; unrelated actor denied. `mark_my_notification_read` changed own persisted feed; unrelated actor cannot change another's row.
- Invalidation before booking cancellation rejected `23514`. After fixture-only booking cancellation, invalidation archived the notification, changed queued delivery `...1408` to `suppressed`, recorded one `conference.booking.notification_invalidated` event. Duplicate invalidation no further event; another actor denied `42501`; cancelled re-enqueue denied `23514`.
- **Important:** producer booking and cancellation were synthetic SQL fixture setup, not WS-05 HTTP decisions. No provider acceptance, sending, retries or signed receipts were produced. WS-05 consumer event hookup and fully executed HTTP/SDK still missing.

### API-E2E-14 / WS07-03 survey publishing, branching, identity boundary

- Survey authoring and respondent Fastify routes, service and restricted repository implemented under `apps/api/src/modules/surveys/`. Operation IDs: `createSurveyDraft`, `addSurveyQuestion`, `addSurveyBranch`, `publishSurveyVersion`, `createSurveyCampaign`, `openSurveyCampaign`, `inviteSurveyRecipient`, `submitInvitedSurveyResponse`, `getMySurveyInvitationForm`. SQL candidate `forward/0012-communications.sql` contains nine actor-scoped functions, all deployed **to isolated PG18 only**.
- Published survey version `70070000-0000-4000-8000-000000001501`, two questions `...1502` and `...1503` with a forward-only equality branch `...1504`. Persisted one `survey.version.published` event; exact replay returned original publication timestamp; unrelated actor denied `42501`; mutation after publish denied `23514`.
- Identified campaign `...1505`, invitation `...1506`, response `...1512`, two answer rows, attached `person_id=...1001`. Exact replay accepted; conflicting answers denied `23505`; unrelated recipient denied `42501`. Branch tests on invitation `...1514`: choosing yes without required followup, choosing no with hidden answer, or invalid option all denied `23514` without response; choosing no alone persisted one answer.
- Anonymous campaign `...1520` invitation `...1521`, response `...1522`: persisted `person_id=NULL`, no confidential escrow links, invitation redeemed at day granularity. Confidential campaign `...1532`, response `...1534`: missing explicit identity escrow consent denied `23514`; consent `...1531` yielded response with `person_id=NULL` and exactly one separate `survey_confidential_links` row; raw SELECT against escrow by `becomuna_app` denied `42501`. Exact confidential replay verified; missing consent on replay denied `23505`.
- Authorized respondent's own `my_survey_invitation_form(...1521)` returned published questions, branch predicates and invitation state; unrelated actor denied `42501`. The projection excludes tokens, responses, persons and identity escrow.
- No public bearer-token redemption, external invitation send, authorized aggregate/export, or full HTTP/SDK execution. Small-cell aggregate disclosure belongs WS-09; remain withheld until reviewed.

### WS07-01b CRM and consent-aware delivery intent

- Four restricted SQL CRM functions in `forward/0012-communications.sql` (not an applied migration), exposed through new `apps/api/src/modules/crm/` routes: `createConsentedProspect`, `listOrganizationProspects`, `createRecruitmentList`, `addRecruitmentListMember`. Manager-only creation uses existing verified person contact, current marketing consent and opt-in. Existing prospect identity must be reused; advisory transaction lock serializes same person/contact claims. No anonymous public prospect creation or identity bypass.
- Synthetic prospect `...1600`, recruitment list `...1601`, membership `...1602` persisted on isolated Neon. Exact replay accepted; new prospect ID with same person/contact rejected `23505`; changed list name rejected `23505`; unrelated actor CRM read and membership creation rejected `42501`, independent unauthorized membership count zero.
- `becomuna_auth.prepare_campaign_delivery_intent` added to `forward/0012-communications.sql`, with `prepareCampaignDeliveryIntent` in Communications routes/service/repository. It performs a **second consent, preference, contact, suppression and sender check** when a due scheduled recipient is prepared. Produces a durable `campaign_deliveries` record with `state=queued|suppressed`, `provider_ref=NULL`, and `campaign.delivery.intent_recorded` event explicitly stating `providerAccepted=false`. Does **not** call any transport, claim a send, or bypass a required send-time recheck.
- Synthetic due-time fixtures used only on isolated branch: eligible campaign `...1202` recipient `3e200cc4-02c6-4350-a1f7-b41a6b3fb9fe` produced queued intent `...1701`, provider reference null. After opt-out, campaign `...1203` recipient `0cc192d5-573f-44f6-9a81-0f6830f67965` produced suppressed intent `...1702`; same replay returned suppressed; differing delivery ID rejected `23505`; independent readback one intent, one decision event.
- All **23** WS-07 restricted functions installed on isolated PG18 branch pass catalog audit for SECURITY DEFINER, fixed `search_path=public, pg_temp`, `becomuna_app` execute, and no PUBLIC execute. **Canonical `0012-communications` functions are on isolated Neon and disposable catalogs; primary `becomuna_v1` remains through `0009` (owner-deferred).**
- Remaining CRM gap: verified public interest capture purpose-token from WS-06 website forms; external email/SMS provider transport and authenticated receipt ingestion; WS-01 invite conversion, and WS-09 aggregate disclosure.

### Integration status

- `WS07-INTEGRATION-001`: WS-00 [issue #10](https://github.com/bryanhkelly/becomuna/issues/10) owns shared registration of both route modules, approved `becomuna_auth` SQL compiler/source, migration ledger allocation, root OpenAPI generation and generated SDK and complete HTTP/SDK regression. No WS-07 forward version has been allocated or applied to primary.
- `WS07-INTEGRATION-002`: WS-03/04 main branch Prettier warnings additionally block exact-main green verification; [issue #13](https://github.com/bryanhkelly/becomuna/issues/13). WS-07 owns its own source formatting and must correct those warnings independently.
- `WS07-INTEGRATION-003`: WS-05 conference booking/cancellation producer must invoke the consumer contract with source event identity, no restricted notes. WS-01/02 invitation/consent and WS-06 assurance task consumers remain separate, no duplicated implementations.
- `WS07-INTEGRATION-004`: WS-09 privacy disclosure policy required for aggregate/export, especially anonymous/confidential small cells.

**Bottom line:** Source implemented and real isolated restricted SQL permissions/business transitions verified for notification, campaign and survey slices. **Not API/SDK accepted; not integrated on primary; provider sending and several retained workflows remain incomplete.**

## Blockers

- `WS07-DB-01` — owner WS-00 + WS-07; dependency restricted SQL function review, forward migration allocation and actor/security tests; attempted candidate `4b01c92`; affected CAP-001–003; independent service/route/policy code committed; remaining migration, registration, SDK, database execution and receipts.
- `WS07-EVENT-02` — owner WS-05 / WS-04; dependency real booking/release event/public composition; attempted current bookings contract inspection; affected automatic WS07-02; independent booking-specific intent command implemented; remaining canonical producer invocation and cancellation invalidation.
- `WS07-CAMPAIGN-03` — owner WS-07 + WS-00; dependency consent/sender verification and scoped CRM/campaign DB contracts; attempted legacy and model inspection; affected API-E2E-09; independent suppression/retry policy added; remaining all end-to-end operations.
- `WS07-SURVEY-04` — owner WS-07 + WS-09; dependency response-mode identity privacy and disclosure contract; attempted schema inspection; affected API-E2E-14; no unsafe export written; remaining survey lifecycle and tests.
- `WS07-TASK-05` — owner WS-06; dependency canonical task/evidence public contract; affected WS07-04; no duplicate workflow engine; remaining consumer integration.

**Acceptance:** NOT complete. No WS-07 capability is marked executed/verified merely because source was committed or a historical CI run was green.
