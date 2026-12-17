# WS-07 consumer contract

- Notification feed: `listMyNotifications` returns `{ items, nextCursor }`. Items contain `id`, `kind`, `state`, `payload`, and `createdAt`; a feed row is intent, not provider acceptance.
- Read state: `markMyNotificationRead` is actor-only and idempotent.
- The feed is newest first (creation time, then id); `state=unread` returns unread notifications only. The cursor is the last notification id of the previous page.
- Unread count: `getMyNotificationSummary` returns `{ unread }`, the actor's own unread total, for the product shell. Never count one loaded page instead.
- Conference producer: ordinary booking and cancellation transactions invoke `materialize_conference_notification` (migration `0012-communications`). Consumers must not call a follow-up notification route.
- Delivery intent: `prepareCampaignDeliveryIntent` returns only `queued` or `suppressed` and always `providerAccepted: false`.
- CRM: prospect contact is reused and scoped. Public capture, identity invitations, and enrollment conversion remain owner-bound seams with WS-01 and WS-02.
- Surveys: published versions are immutable; response modes are identified, anonymous, or confidential. Identity escrow is never included in general projections.
- Source facts for WS-09: notification/delivery identity, state, source aggregate, occurrence time, policy decision, and provider reference when an authenticated receipt exists. Anonymous survey identity links are never source facts.

## Notification payload disposition

The stable feed item envelope is typed; the nested payload remains a
producer-specific JSON object. For a conference booking, the ordinary
transactional producer records exactly the source, booking ID, producer
event ID and event kind. It does not include private conference notes,
contact addresses or a provider delivery receipt. Read state is independent
of the original payload and transport state.

The feed and mark-read owner commands authorize the actual authenticated
recipient, not every staff member with access to the source Class or
organization. UUID pagination is not chronological ordering. Archived
notifications can remain in the recipient's feed; marking an archived
notification read is not permitted.

The expanded conference SDK journey checks the exact producer payload and
recipient against independent database evidence, same-organization and
foreign-person feed isolation and mark-read denial, unchanged unread state
after denied commands, and stable replay of the authorized read operation.
The test covers conference notifications, not every possible producer kind.
Do not infer delivery, attendance or learner engagement from feed state.

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `campaign_recipients`: Frozen recipient grain. Destination and contact value are restricted; dedupe according to the campaign owner contract. Source fields: `id`, `campaign_id`, `prospect_id`, `created_at`.
- `campaign_message_versions`: Immutable published message grain. Join through `campaign_id`; use `id`, `revision`, `published_at` and `created_at`. Subject and body are content, not general reporting inputs.
- `campaign_deliveries`: One durable delivery identity per prepared recipient. Join via `recipient_id` to the frozen audience and campaign owner. State is the current transport projection, not a count of attempts. Source fields: `id`, `recipient_id`, `state`, `provider_ref`, `attempted_at`, `created_at`. Provider references are restricted correlation evidence.
- `domain_events` for `aggregate_type=campaign_recipient`, `event_kind=campaign.delivery.intent_recorded`: Original policy decision and delivery identity. The event's `occurred_at` is decision time; `created_at` is record time. The API replay returns this original decision, never a subsequent transport outcome.
- `domain_events` for `aggregate_type=campaign_delivery`: Claim, attempt, outcome, invalidation and authenticated receipt records. Join `aggregate_id` to delivery identity and then to recipient and campaign owner. Attempt starts have unique event IDs, claim IDs, provider and attempt number. Outcome events reference the attempt ID and record acceptance, rejection or uncertainty and optional retry time. Receipt events record provider event identity, provider reference, state and provider occurrence time. Deduplicate receipts by provider plus event ID, not timestamp. Distinguish provider event time from database record time; never count a replay or claim as another attempt.
- `contact_suppressions`: Organization/channel/address-scoped restriction on future delivery; provider bounce, complaint or suppression can establish it. Address and reason details are restricted. It is not a survey response or a learner engagement fact.
- `notifications`: Recipient intent and read state. Join to the authoritative producer event where present; do not assume every notification has a provider delivery. Source fields: `id`, `person_id`, `kind`, `state`, `created_at`.
- `notification_deliveries`: Channel delivery attempt separate from the feed or read state. Source fields: `id`, `notification_id`, `channel`, `state`, `provider_ref`, `attempted_at`.
- `survey_responses`: Response grain tied to the campaign's published version. No identity for anonymous response; confidential response identity must not be joined into general reporting. Source fields: `id`, `campaign_id`, `submitted_at`.
- `survey_answers`: Answer tied to the versioned question; value requires authorized disclosure, not general export. Source fields: `id`, `response_id`, `question_id`.
- `survey_confidential_links`: Restricted escrow linkage, explicitly excluded from general reporting inputs. Source fields: `id`, `response_id`, `consent_id`.

Use domain_events (aggregate_type, aggregate_id, event_kind, occurred_at) for producer attribution where actually persisted. Campaign and survey HTTP acceptance passed in integrity CI. The Phase 04 candidate adds migrations `0030` and `0031`, durable attempt and receipt evidence, and signed HTTP ingestion. These additions require exact-candidate regression and isolated database verification before acceptance. Live provider receipt, aggregate/export disclosure and remaining assurance composition are not established. No survey identity escrow is a general reporting source.

### Communications state interpretation

A queued intent is not a send. A begun attempt is unconfirmed until durable
outcome or authenticated receipt evidence resolves it. Accepted means the
transport accepted the request; sent and delivered require separate provider
events. Bounced, complained, failed and suppressed are distinct. Retain all
authenticated receipt events even if they do not change the latest projection.
Do not treat state as a chronological event log or infer a delivery timestamp
from `attempted_at`. A complaint or bounce may supersede a prior delivery.
Do not expose raw provider IDs, addresses, message bodies or consent evidence
to unrestricted reporting. No open, click or participation fact is inferred
from any of these transport events.

## Retained business scope and acceptance

The following domain requirements, stable capability references and original scenario IDs are retained from the former parallel directive. They define business scope, not an active assignment or a claim that every scenario has passed. Current source, contracts and authorized integration state govern implementation. Review discrepancies rather than silently dropping a requirement. Original directive: [historical source](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/workstreams/ws-07/DIRECTIVE.md).

| Coordination item                                       | Contract                                                                                                                                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Capability/gap references                               | CAP-011; G02 where private notes excluded, G09, G13, G14, G17; website CRM, surveys and assurance verbs                                                                                                      |
| Dependencies                                            | WS-01 identity/consent/preferences; WS-06 launch/task/publication contracts; support WS-03/04/05 notifications before full campaign slice; WS-09 consumes safe aggregates                                    |
| Single-writer module/component ownership                | communications/campaigns/CRM/surveys/notifications, PLAT-01/02/04 and templates when actual consumer; reusable event-to-notification intent and receipt processing; WS-06 owns reusable task/assurance core. |
| Existing operations/DB contracts to preserve or inspect | Canonical campaigns, sender identities, contact/consent/suppression, notifications/domain_events, versioned surveys/response model; inspect actual signatures, do not invent provider receipts.              |

## Owned business requirements

- Capture lead/prospect/interest form/event and consent; scoped recruitment lists, invitation/conversion to account/person/enrollment via WS-01/02; sender identity validation per org; Who/What/Do/How packages, message templates, segmentation and bounded campaign preview, audience snapshot, schedule/cancel/send, delivery/bounce/report/retry. Freeze audience evidence; enforce current consent/unsubscribe/suppression at delivery; distinguish draft/scheduled/accepted/sent/delivered/bounced/failed.
- Durable event-to-notification intent, feed/read state and preferences; assignment/session/conference reminders, operational follow-up and invitation. Use existing event/notification/task model. Provider adapter and authenticated receipts, dedupe/retry/backoff, idempotent scheduling and no real send from development. If provider unavailable prove internal intent and controlled sandbox/test transport honestly. Keep provider credentials out of git, no new queue platform absent demonstrated requirement.
- Versioned surveys/forms, audience/invite, branching, response modes (anonymous vs confidential), submission, authorized aggregate/export; protect identity links, prevent small-cell leakage. Assurance task/evidence review/remediation via WS-06 shared task/requirements components, not duplicate. Cross-domain engagement rules are explicit existing product needs, no speculative generic automation engine. Classroom Connect delivery uses this service; WS-05 owns conference/domain content and restricted notes.

### Retained inventory from the prior complete API directive

The following original requirements remain in scope subject to the ownership boundaries above; where they overlap another workstream, consume its public contract instead of rebuilding it. Treat actual retained legacy evidence and approved canonical model as the authority for specific policies.

**Original phase H**

- Prospects/leads, interest forms/events, family recruitment, invitations, conversion to person/account/enrollment, segmentation/contact lists, consent provenance, unsubscribe/suppression, scoped sender identities, message templates/packages and campaign creation, preview, audience snapshot, schedule, cancel, send, delivery/bounce/failure/retry reporting. Respect consent and sender scope at send time, preserve frozen recipient evidence, distinguish draft/scheduled/accepted/sent/delivered. Do not invent successful provider receipts.
- Notifications/feed and preferences, durable event-to-notification intent, assignment/session/conference reminders, account invitation and operational follow-up. Reuse existing events/notifications and task entities. Implement provider adapters with authenticated receipts, dedupe, retry/backoff and failure handling only where necessary; real delivery requires approved credentials and recipients. Test with controlled sandbox or ordinary test transport, explicitly label simulated external delivery.
- Surveys: versioned forms, audience/invite, branching and responses, anonymous/confidential modes, submit/aggregate and authorized export. Protect identity links and small populations. Quality/assurance: requirements, tasks, review, exceptions, remediation, evidence, verification and close. No general-purpose automation platform beyond retained workflows.
- Execute: capture interest with consent, recruit/invite, schedule a campaign to a frozen eligible synthetic audience, verify unsubscribe removes/suppresses the recipient at delivery, reconcile provider/test receipt; complete a survey and authorized aggregate. Do not send real communications to actual people during testing.

## Required executed SDK journeys

The following are minimum ordinary business journeys, not exhaustive endpoint lists. Use real synthetic roles and real persistence. Preserve previously verified references and map every missing retained verb to a test.

- **API-E2E-09 / WS07-01**: public interest capture with consent, staff recruits/invites eligible synthetic prospect through WS-01, freeze campaign recipients, schedule, unsubscribe one before send, controlled delivery/receipt replay; prove suppression, audience snapshot, sender scope and delivery history; no real messages. Unauthorized sender/audience denied.

- **WS07-02**: actual assignment release or conference booking creates durable reminder/notification intent via canonical event, schedule/process twice without duplicate notification, honor preferences, reconcile failure/retry and controlled provider receipt. Separate provider acceptance from DB intent. Verify cancelled/rescheduled booking invalidates obsolete reminder as actual policy requires.

- **API-E2E-14 / WS07-03**: publish survey, scoped invitation, branch/respond/submit; anonymous vs confidential access boundary, permitted aggregate/export, unauthorized identity reconstruction denied; small-cell suppression via coordinated WS-09 disclosure policy. Keep evidence and version pins.

- **WS07-04**: assurance/engagement task assigned, evidence review, remediation and close through WS-06 owner contract; stale prerequisite rejected and duplicate event no extra task. Verify no private learner notes or conference restricted content in messages/audit logs.

## Downstream handoff and boundaries

Provide notification/reminder, sender identity, consent/suppression, invite/campaign and survey contracts to WS-05/06/09. WS-01 owns identity/guardian/consent authority, WS-06 task and publish lifecycle, WS-09 authoritative reporting formulas/disclosure. Do not create parallel CRM person records after conversion.
