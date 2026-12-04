# WS-07 consumer contract

- Notification feed: `listMyNotifications` returns `{ items, nextCursor }`. Items contain `id`, `kind`, `state`, `payload`, and `createdAt`; a feed row is intent, not provider acceptance.
- Read state: `markMyNotificationRead` is actor-only and idempotent.
- Conference producer: ordinary booking and cancellation transactions invoke `materialize_conference_notification` (migration `0012-communications`). Consumers must not call a follow-up notification route.
- Delivery intent: `prepareCampaignDeliveryIntent` returns only `queued` or `suppressed` and always `providerAccepted: false`.
- CRM: prospect contact is reused and scoped. Public capture, identity invitations, and enrollment conversion remain owner-bound seams with WS-01 and WS-02.
- Surveys: published versions are immutable; response modes are identified, anonymous, or confidential. Identity escrow is never included in general projections.
- Source facts for WS-09: notification/delivery identity, state, source aggregate, occurrence time, policy decision, and provider reference when an authenticated receipt exists. Anonymous survey identity links are never source facts.

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `campaign_recipients`: Frozen recipient grain. Destination and contact value are restricted; dedupe according to the campaign owner contract. Source fields: `id`, `campaign_id`, `prospect_id`, `created_at`.
- `campaign_deliveries`: Delivery decision/attempt; queued or suppressed is not provider acceptance, delivery or engagement. Source fields: `id`, `recipient_id`, `state`, `provider_ref`, `attempted_at`.
- `notifications`: Recipient intent and read state. Join to the authoritative producer event where present; do not assume every notification has a provider delivery. Source fields: `id`, `person_id`, `kind`, `state`, `created_at`.
- `notification_deliveries`: Channel delivery attempt separate from the feed or read state. Source fields: `id`, `notification_id`, `channel`, `state`, `provider_ref`, `attempted_at`.
- `survey_responses`: Response grain tied to the campaign's published version. No identity for anonymous response; confidential response identity must not be joined into general reporting. Source fields: `id`, `campaign_id`, `submitted_at`.
- `survey_answers`: Answer tied to the versioned question; value requires authorized disclosure, not general export. Source fields: `id`, `response_id`, `question_id`.
- `survey_confidential_links`: Restricted escrow linkage, explicitly excluded from general reporting inputs. Source fields: `id`, `response_id`, `consent_id`.

Use domain_events (aggregate_type, aggregate_id, event_kind, occurred_at) for producer attribution where actually persisted. Campaign and survey HTTP acceptance passed in integrity CI, but live provider receipt, aggregate/export disclosure and remaining assurance composition are not established. No survey identity escrow is a general reporting source.
