# 05 Websites CRM launch — V0.4.3

82 tables. Generated from the canonical JSON; proposed constraints, not deployed. Cross-domain targets are in the other dictionaries.

## `brands`

Reusable identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `name` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `brand_versions`

Pinned visual identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `brand_id` | uuid | no | brands.id |
| `revision` | integer | no |  |
| `parent_version_id` | uuid | yes | brand_versions.id |
| `tokens` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** brand_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `brand_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** brand_id, parent_version_id

## `brand_assets`

Media used by brand release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `brand_version_id` | uuid | no | brand_versions.id |
| `asset_id` | uuid | no | assets.id |
| `purpose` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** brand_version_id, asset_id

## `website_templates`

Controlled structural template reference

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `code` | text | no |  |
| `name` | text | no |  |

**Unique keys:** code

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `website_template_versions`

Template contract reference only, no design work

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `template_id` | uuid | no | website_templates.id |
| `revision` | integer | no |  |
| `contract` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** template_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `website_template_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** template_id

## `websites`

Managed public presence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `name` | text | no |  |
| `status` | text | no |  draft, active, retired |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `websites_status_allowed` (check): {"expression": "status IN ('draft', 'active', 'retired')"}

**Verbs:** establish, edit, preview, publish, withdraw

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `website_bindings`

Represented business scopes

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_id` | uuid | no | websites.id |
| `entity_id` | uuid | no | entity_refs.id |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** website_id, entity_id

## `website_domains`

Verified hostname routing

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_id` | uuid | no | websites.id |
| `hostname` | text | no |  |
| `state` | text | no |  pending, verified, active, disabled |
| `verified_at` | timestamptz | yes |  |

**Unique keys:** hostname

**Business constraints:** Canonical lowercase IDNA hostname before storage; globally unique canonical hostname; verification required before activation.

**Structured constraint candidates:**

- `website_domains_state_allowed` (check): {"expression": "state IN ('pending', 'verified', 'active', 'disabled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** website_id

## `website_revisions`

Structured content, navigation, routes and pinned visual definitions

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_id` | uuid | no | websites.id |
| `revision` | integer | no |  |
| `template_version_id` | uuid | no | website_template_versions.id |
| `brand_version_id` | uuid | no | brand_versions.id |
| `content` | jsonb | no |  |
| `state` | text | no |  draft, approved, published, retired |

**Unique keys:** website_id, revision; website_id, id

**Business constraints:** revision >= 1.

**Structured constraint candidates:**

- `website_revisions_state_allowed` (check): {"expression": "state IN ('draft', 'approved', 'published', 'retired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** website_id, template_version_id, brand_version_id

## `website_revision_assets`

Approved media placement

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_revision_id` | uuid | no | website_revisions.id |
| `asset_id` | uuid | no | assets.id |
| `purpose` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** website_revision_id, asset_id

## `media_releases`

Rights or subject release evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `asset_id` | uuid | no | assets.id |
| `consent_id` | uuid | yes | consents.id |
| `rights_basis` | text | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Restricted rights and consent evidence; audited authorized access.

**Index candidates:** asset_id, consent_id

## `website_publications`

Published release and withdrawal history

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_revision_id` | uuid | no | website_revisions.id |
| `published_by` | uuid | no | persons.id |
| `published_at` | timestamptz | no |  |
| `withdrawn_at` | timestamptz | yes |  |
| `website_id` | uuid | no | websites.id |

**Unique keys:** See business constraints.

**Business constraints:** Composite FK (website_id,website_revision_id) REFERENCES website_revisions(website_id,id). Partial UNIQUE(website_id) WHERE withdrawn_at IS NULL. Publish transaction locks website, withdraws existing release, inserts new release referencing approved frozen revision. withdrawn_at >= published_at when supplied.

**Structured constraint candidates:**

- `website_publications_revision_same_website` (foreign_key): {"columns": ["website_id", "website_revision_id"], "target_table": "website_revisions", "target_columns": ["website_id", "id"]}
- `website_publications_one_active` (partial_unique): {"columns": ["website_id"], "predicate": "withdrawn_at IS NULL"}
- `website_publications_withdrawal_order` (check): {"expression": "withdrawn_at IS NULL OR withdrawn_at >= published_at"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** website_revision_id, published_by

## `website_preview_grants`

Revocable scoped reviewer access

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_revision_id` | uuid | no | website_revisions.id |
| `grantee_id` | uuid | yes | persons.id |
| `token_digest` | text | yes |  |
| `expires_at` | timestamptz | no |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one reviewer principal or token digest; expiry mandatory.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** website_revision_id, grantee_id

## `website_forms`

Public form definition

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_id` | uuid | no | websites.id |
| `kind` | text | no |  inquiry, interest, registration, application, contact, other |
| `configuration` | jsonb | no |  |
| `state` | text | no |  draft, active, closed |

**Unique keys:** See business constraints.

**Business constraints:** Configuration on identity is draft-only; published version is authoritative for submissions and consent.

**Structured constraint candidates:**

- `website_forms_kind_allowed` (check): {"expression": "kind IN ('inquiry', 'interest', 'registration', 'application', 'contact', 'other')"}
- `website_forms_state_allowed` (check): {"expression": "state IN ('draft', 'active', 'closed')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** website_id

## `website_form_submissions`

Captured form and consent

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `form_id` | uuid | no | website_forms.id |
| `prospect_id` | uuid | yes | prospects.id |
| `consent_id` | uuid | yes | consents.id |
| `response` | jsonb | no |  |
| `submitted_at` | timestamptz | no |  |
| `form_version_id` | uuid | no | website_form_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** Composite same-form version integrity; consent evidence must match published wording and purpose.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** form_id, prospect_id, consent_id

## `website_go_links`

Stable short link

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_id` | uuid | no | websites.id |
| `code` | text | no |  |
| `destination` | text | no |  |
| `state` | text | no |  active, disabled, expired |

**Unique keys:** code

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `website_go_links_state_allowed` (check): {"expression": "state IN ('active', 'disabled', 'expired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** website_id

## `interest_events`

Recruitment event

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `deployment_id` | uuid | yes | deployments.id |
| `event_id` | uuid | no | calendar_events.id |
| `title` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** deployment_id, event_id

## `interest_event_registrations`

Interest event participation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `event_id` | uuid | no | interest_events.id |
| `prospect_id` | uuid | no | prospects.id |
| `state` | text | no |  registered, attended, cancelled, no_show |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `interest_event_registrations_state_allowed` (check): {"expression": "state IN ('registered', 'attended', 'cancelled', 'no_show')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** event_id, prospect_id

## `sender_identities`

Verified organization sender

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `organization_id` | uuid | no | organizations.id |
| `channel` | text | no |  |
| `address` | text | no |  |
| `verified_at` | timestamptz | yes |  |

**Unique keys:** organization_id, channel, address

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** organization_id

## `campaigns`

Recruitment or engagement campaign

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `sender_id` | uuid | no | sender_identities.id |
| `title` | text | no |  |
| `state` | text | no |  draft, scheduled, sending, completed, cancelled |
| `scheduled_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `campaigns_state_allowed` (check): {"expression": "state IN ('draft', 'scheduled', 'sending', 'completed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id, sender_id

## `campaign_lists`

Reusable contact audience

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `name` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `campaign_list_members`

Audience membership

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `list_id` | uuid | no | campaign_lists.id |
| `prospect_id` | uuid | no | prospects.id |

**Unique keys:** list_id, prospect_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** list_id, prospect_id

## `campaign_recipients`

Frozen campaign audience

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `campaign_id` | uuid | no | campaigns.id |
| `prospect_id` | uuid | no | prospects.id |
| `address` | text | no |  |
| `normalized_destination` | text | no |  |

**Unique keys:** campaign_id, prospect_id; campaign_id, normalized_destination

**Business constraints:** Deduplicate campaign plus normalized delivery destination within channel, even across multiple prospect records; honor suppression and consent at delivery. Campaign channel is fixed; normalization is channel-specific and verified before insertion; suppression checked at delivery. Same destination only once per campaign.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** campaign_id, prospect_id

## `campaign_deliveries`

Delivery attempt and provider evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `recipient_id` | uuid | no | campaign_recipients.id |
| `provider_ref` | text | yes |  |
| `state` | text | no |  queued, sent, delivered, failed, suppressed, bounced |
| `attempted_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `campaign_deliveries_state_allowed` (check): {"expression": "state IN ('queued', 'sent', 'delivered', 'failed', 'suppressed', 'bounced')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** recipient_id

## `communication_preferences`

Channel preferences and suppression

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `channel` | text | no |  |
| `purpose` | text | no |  |
| `state` | text | no |  opted_in, opted_out |

**Unique keys:** person_id, channel, purpose

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `communication_preferences_state_allowed` (check): {"expression": "state IN ('opted_in', 'opted_out')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id

## `contact_suppressions`

Address-based unsubscribe and bounce

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `organization_id` | uuid | no | organizations.id |
| `channel` | text | no |  |
| `address` | text | no |  |
| `reason` | text | no |  |
| `recorded_at` | timestamptz | no |  |

**Unique keys:** organization_id, channel, address

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** organization_id

## `communication_threads`

Scoped correspondence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `scope_id` | uuid | no | entity_refs.id |
| `subject` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** scope_id

## `communication_participants`

Authorized thread member

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `thread_id` | uuid | no | communication_threads.id |
| `person_id` | uuid | no | persons.id |

**Unique keys:** thread_id, person_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** thread_id, person_id

## `communication_messages`

Sent message

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `thread_id` | uuid | no | communication_threads.id |
| `sender_id` | uuid | no | persons.id |
| `body` | text | no |  |
| `sent_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** thread_id, sender_id

## `notifications`

Recipient notification

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `kind` | text | no |  announcement, reminder, message, workflow, academic, safety, other |
| `payload` | jsonb | no |  |
| `state` | text | no |  unread, read, archived |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `notifications_kind_allowed` (check): {"expression": "kind IN ('announcement', 'reminder', 'message', 'workflow', 'academic', 'safety', 'other')"}
- `notifications_state_allowed` (check): {"expression": "state IN ('unread', 'read', 'archived')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id

## `notification_deliveries`

Notification delivery attempt

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `notification_id` | uuid | no | notifications.id |
| `channel` | text | no |  |
| `provider_ref` | text | yes |  |
| `state` | text | no |  queued, sent, delivered, failed, suppressed |
| `attempted_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `notification_deliveries_state_allowed` (check): {"expression": "state IN ('queued', 'sent', 'delivered', 'failed', 'suppressed')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** notification_id

## `scheduled_reminders`

Scheduled message intent

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `event_id` | uuid | no | calendar_events.id |
| `person_id` | uuid | no | persons.id |
| `send_at` | timestamptz | no |  |
| `state` | text | no |  scheduled, sent, failed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `scheduled_reminders_state_allowed` (check): {"expression": "state IN ('scheduled', 'sent', 'failed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** event_id, person_id

## `launch_workflows`

Durable establishment workflow

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | yes | operations.id |
| `site_id` | uuid | no | sites.id |
| `owner_id` | uuid | no | organizations.id |
| `state` | text | no |  draft, in_progress, completed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** Nullable operation_id intentionally supports pre-establishment planning.

**Structured constraint candidates:**

- `launch_workflows_state_allowed` (check): {"expression": "state IN ('draft', 'in_progress', 'completed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, site_id, owner_id

## `work_tasks`

Shared administrative work item

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `scope_id` | uuid | no | entity_refs.id |
| `launch_id` | uuid | yes | launch_workflows.id |
| `assignee_id` | uuid | yes | persons.id |
| `title` | text | no |  |
| `state` | text | no |  pending, in_progress, blocked, completed, cancelled |
| `due_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `work_tasks_state_allowed` (check): {"expression": "state IN ('pending', 'in_progress', 'blocked', 'completed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** scope_id, launch_id, assignee_id

## `work_task_dependencies`

Work dependency

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `task_id` | uuid | no | work_tasks.id |
| `prerequisite_id` | uuid | no | work_tasks.id |

**Unique keys:** task_id, prerequisite_id

**Business constraints:** No self-dependency; reject cycles under transaction-level serialization for workflow.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** task_id, prerequisite_id

## `jurisdictions`

Regulatory authority scope

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `name` | text | no |  |
| `code` | text | no |  |

**Unique keys:** code

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `requirements`

Controlled readiness or compliance requirement

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `jurisdiction_id` | uuid | yes | jurisdictions.id |
| `code` | text | no |  |
| `title` | text | no |  |

**Unique keys:** owner_id, code

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id, jurisdiction_id

## `requirement_versions`

Published requirements

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `requirement_id` | uuid | no | requirements.id |
| `revision` | integer | no |  |
| `criteria` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** requirement_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `requirement_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** requirement_id

## `requirement_evaluations`

Evidence-based readiness determination

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `requirement_version_id` | uuid | no | requirement_versions.id |
| `subject_id` | uuid | no | entity_refs.id |
| `actor_id` | uuid | no | persons.id |
| `state` | text | no |  pending, satisfied, unsatisfied, waived, expired |
| `evaluated_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `requirement_evaluations_state_allowed` (check): {"expression": "state IN ('pending', 'satisfied', 'unsatisfied', 'waived', 'expired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** requirement_version_id, subject_id, actor_id

## `requirement_evidence`

Supporting document

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `evaluation_id` | uuid | no | requirement_evaluations.id |
| `document_version_id` | uuid | no | document_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** evaluation_id, document_version_id

## `operating_authorizations`

Independent authorization to operate

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `issuer_id` | uuid | no | organizations.id |
| `jurisdiction_id` | uuid | yes | jurisdictions.id |
| `kind` | text | no |  institutional, regulatory, facility, program, other |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `state` | text | no |  pending, approved, denied, suspended, expired, revoked |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Structured constraint candidates:**

- `operating_authorizations_kind_allowed` (check): {"expression": "kind IN ('institutional', 'regulatory', 'facility', 'program', 'other')"}
- `operating_authorizations_state_allowed` (check): {"expression": "state IN ('pending', 'approved', 'denied', 'suspended', 'expired', 'revoked')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, issuer_id, jurisdiction_id

## `incidents`

Restricted incident record

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `person_id` | uuid | yes | persons.id |
| `reporter_id` | uuid | no | persons.id |
| `occurred_at` | timestamptz | no |  |
| `details` | jsonb | no |  |
| `state` | text | no |  open, under_review, resolved, closed |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `incidents_state_allowed` (check): {"expression": "state IN ('open', 'under_review', 'resolved', 'closed')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** operation_id, person_id, reporter_id

## `safeguarding_cases`

Restricted safeguarding investigation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `subject_id` | uuid | no | persons.id |
| `case_owner_id` | uuid | no | persons.id |
| `state` | text | no |  open, triaged, investigating, resolved, closed |
| `details` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `safeguarding_cases_state_allowed` (check): {"expression": "state IN ('open', 'triaged', 'investigating', 'resolved', 'closed')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** operation_id, subject_id, case_owner_id

## `safeguarding_events`

Restricted case history

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `case_id` | uuid | no | safeguarding_cases.id |
| `actor_id` | uuid | no | persons.id |
| `kind` | text | no |  report, triage, assignment, review, escalation, external_report, resolution, other |
| `occurred_at` | timestamptz | no |  |
| `details` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `safeguarding_events_kind_allowed` (check): {"expression": "kind IN ('report', 'triage', 'assignment', 'review', 'escalation', 'external_report', 'resolution', 'other')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** case_id, actor_id

## `survey_definitions`

Reusable feedback, needs, qualification or impact questionnaire

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `code` | text | no |  |
| `title` | text | no |  |
| `purpose` | text | no |  feedback, qualification, needs, impact, other |

**Unique keys:** owner_id, code

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `survey_definitions_purpose_allowed` (check): {"expression": "purpose IN ('feedback', 'qualification', 'needs', 'impact', 'other')"}

**Verbs:** author, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** owner_id

## `survey_versions`

Immutable published questionnaire

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `survey_id` | uuid | no | survey_definitions.id |
| `revision` | integer | no |  |
| `locale` | text | no |  |
| `state` | text | no |  draft, published, retired |
| `published_at` | timestamptz | yes |  |

**Unique keys:** survey_id, revision

**Business constraints:** revision >= 1; freeze questions, options and branch rules after release.

**Structured constraint candidates:**

- `survey_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** publish, retire

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** survey_id

## `survey_questions`

Ordered question and response contract

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `version_id` | uuid | no | survey_versions.id |
| `key` | text | no |  |
| `position` | integer | no |  |
| `prompt` | text | no |  |
| `kind` | text | no |  text, number, single_choice, multiple_choice, rating, boolean |
| `required` | boolean | no |  |
| `configuration` | jsonb | no |  |

**Unique keys:** version_id, key; version_id, position

**Business constraints:** position >= 1; configuration contains validated stable option keys and scale.

**Structured constraint candidates:**

- `survey_questions_kind_allowed` (check): {"expression": "kind IN ('text', 'number', 'single_choice', 'multiple_choice', 'rating', 'boolean')"}

**Verbs:** author

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** version_id

## `survey_branch_rules`

Conditional question visibility

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `version_id` | uuid | no | survey_versions.id |
| `source_question_id` | uuid | no | survey_questions.id |
| `target_question_id` | uuid | no | survey_questions.id |
| `predicate` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Both questions same version; forward-only acyclic branches; validate option references.

**Verbs:** define

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** version_id, source_question_id, target_question_id

## `survey_campaigns`

Scoped delivery of a published survey

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `version_id` | uuid | no | survey_versions.id |
| `scope_id` | uuid | no | entity_refs.id |
| `owner_id` | uuid | no | organizations.id |
| `mode` | text | no |  identified, anonymous, confidential |
| `state` | text | no |  draft, open, closed, cancelled |
| `starts_at` | timestamptz | no |  |
| `ends_at` | timestamptz | yes |  |
| `min_cell_size` | integer | no |  |

**Unique keys:** See business constraints.

**Business constraints:** min_cell_size >= 1; valid period; freeze respondent mode at opening; authorization and consent purpose required.

**Structured constraint candidates:**

- `survey_campaigns_mode_allowed` (check): {"expression": "mode IN ('identified', 'anonymous', 'confidential')"}
- `survey_campaigns_state_allowed` (check): {"expression": "state IN ('draft', 'open', 'closed', 'cancelled')"}

**Verbs:** open, close

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** version_id, scope_id, owner_id

## `survey_invitations`

Restricted delivery and redemption eligibility

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `campaign_id` | uuid | no | survey_campaigns.id |
| `recipient_id` | uuid | no | persons.id |
| `token_digest` | text | no |  |
| `expires_at` | timestamptz | no |  |
| `redeemed_at` | timestamptz | yes |  |

**Unique keys:** token_digest

**Business constraints:** One-use token; anonymous redemption must not preserve response linkage.

**Verbs:** invite, redeem

**History:** Stable record; audit consequential changes.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** campaign_id, recipient_id

## `survey_responses`

Submitted response without compulsory identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `campaign_id` | uuid | no | survey_campaigns.id |
| `person_id` | uuid | yes | persons.id |
| `receipt_key` | uuid | no |  |
| `submitted_at` | timestamptz | no |  |

**Unique keys:** campaign_id, receipt_key

**Business constraints:** Identified mode requires person; anonymous/confidential modes forbid person; anonymous has no link to invitation or escrow. Anonymous mode must not store invitation id, stable person-linked receipt or correlatable raw request metadata; review timing inference and retention; no individual anonymous response linkage in general metric lineage.

**Verbs:** submit

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** campaign_id, person_id

## `survey_answers`

Typed question answer tied to pinned survey

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `response_id` | uuid | no | survey_responses.id |
| `question_id` | uuid | no | survey_questions.id |
| `value` | jsonb | no |  |

**Unique keys:** response_id, question_id

**Business constraints:** Question belongs to campaign version; validate type/options and branching.

**Verbs:** record

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** response_id, question_id

## `survey_confidential_links`

Separately restricted confidential respondent identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `response_id` | uuid | no | survey_responses.id |
| `person_id` | uuid | no | persons.id |
| `consent_id` | uuid | yes | consents.id |

**Unique keys:** response_id

**Business constraints:** Only confidential campaigns; never join in general reporting; audited authorized reidentification only.

**Verbs:** record, authorized resolve

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** response_id, person_id, consent_id

## `survey_trigger_rules`

Rule to invite eligible participants after business event

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `campaign_id` | uuid | no | survey_campaigns.id |
| `event_kind` | text | no |  |
| `cooldown_days` | integer | no |  |
| `max_invites` | integer | no |  |
| `enabled` | boolean | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Nonnegative cooldown; max_invites positive; enforce deduplication and consent.

**Verbs:** enable, disable

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** campaign_id

## `qualification_definitions`

Reusable qualification framework

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `code` | text | no |  |
| `title` | text | no |  |

**Unique keys:** owner_id, code

**Business constraints:** See cross-domain invariants.

**Verbs:** author, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** owner_id

## `qualification_versions`

Versioned qualification criteria

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `definition_id` | uuid | no | qualification_definitions.id |
| `revision` | integer | no |  |
| `survey_version_id` | uuid | yes | survey_versions.id |
| `state` | text | no |  draft, published, retired |

**Unique keys:** definition_id, revision

**Business constraints:** revision >= 1; freeze requirements and questionnaire at release.

**Structured constraint candidates:**

- `qualification_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** publish

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** definition_id, survey_version_id

## `qualification_requirements`

Required condition of qualification

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `qualification_version_id` | uuid | no | qualification_versions.id |
| `requirement_version_id` | uuid | no | requirement_versions.id |
| `required` | boolean | no |  |
| `applicability` | jsonb | no |  |

**Unique keys:** qualification_version_id, requirement_version_id

**Business constraints:** See cross-domain invariants.

**Verbs:** define

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** qualification_version_id, requirement_version_id

## `qualification_applications`

Applicant review for site, organization or operation suitability

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `version_id` | uuid | no | qualification_versions.id |
| `subject_id` | uuid | no | entity_refs.id |
| `applicant_id` | uuid | no | organizations.id |
| `response_id` | uuid | yes | survey_responses.id |
| `deployment_id` | uuid | yes | deployments.id |
| `state` | text | no |  draft, submitted, in_review, decided, withdrawn |
| `submitted_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Subject kind must be eligible; survey matches definition; scope and applicant authority checked.

**Structured constraint candidates:**

- `qualification_applications_state_allowed` (check): {"expression": "state IN ('draft', 'submitted', 'in_review', 'decided', 'withdrawn')"}

**Verbs:** apply, submit, review, withdraw

**History:** Stable record; audit consequential changes.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** version_id, subject_id, applicant_id, response_id, deployment_id

## `qualification_evidence_requests`

Evidence request against specific qualification criterion

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `application_id` | uuid | no | qualification_applications.id |
| `requirement_id` | uuid | no | qualification_requirements.id |
| `requested_by` | uuid | no | persons.id |
| `due_at` | timestamptz | yes |  |
| `state` | text | no |  open, submitted, accepted, rejected, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** Requirement belongs to application version; evidence evaluation uses canonical requirement evaluation.

**Structured constraint candidates:**

- `qualification_evidence_requests_state_allowed` (check): {"expression": "state IN ('open', 'submitted', 'accepted', 'rejected', 'cancelled')"}

**Verbs:** request, accept, reject

**History:** Stable record; audit consequential changes.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** application_id, requirement_id, requested_by

## `qualification_review_evidence`

Submission or verification for requested qualification evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `request_id` | uuid | no | qualification_evidence_requests.id |
| `evaluation_id` | uuid | yes | requirement_evaluations.id |
| `document_version_id` | uuid | yes | document_versions.id |
| `submitted_by` | uuid | no | persons.id |
| `submitted_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** At least one evidence source; evaluation matches subject and requirement; restrict evidence to approved reviewers.

**Verbs:** submit, verify

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** request_id, evaluation_id, document_version_id, submitted_by

## `qualification_decisions`

Authorized qualification and program fit decision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `application_id` | uuid | no | qualification_applications.id |
| `reviewer_id` | uuid | no | persons.id |
| `decision` | text | no |  approved, conditional, denied, revoked |
| `conditions` | jsonb | no |  |
| `decided_at` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `supersedes_id` | uuid | yes | qualification_decisions.id |
| `is_current` | boolean | no |  |

**Unique keys:** See business constraints.

**Business constraints:** One current decision per application; conditional approval requires conditions; no automatic operating authorization; reviewed evidence pinned. Partial unique current per application and unique predecessor; serialized same-application revisions; pin evidence through qualification_decision_evidence.

**Structured constraint candidates:**

- `qualification_decisions_decision_allowed` (check): {"expression": "decision IN ('approved', 'conditional', 'denied', 'revoked')"}

**Verbs:** approve, deny, revoke

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** application_id, reviewer_id, supersedes_id

## `qualification_decision_conditions`

Tracked conditional approval requirement or remediation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `decision_id` | uuid | no | qualification_decisions.id |
| `requirement_id` | uuid | no | qualification_requirements.id |
| `task_id` | uuid | yes | work_tasks.id |
| `due_at` | timestamptz | yes |  |
| `state` | text | no |  open, satisfied, waived, expired |

**Unique keys:** See business constraints.

**Business constraints:** Condition must belong to application framework; satisfying condition does not itself authorize operation.

**Structured constraint candidates:**

- `qualification_decision_conditions_state_allowed` (check): {"expression": "state IN ('open', 'satisfied', 'waived', 'expired')"}

**Verbs:** satisfy, review

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** decision_id, requirement_id, task_id

## `deployment_blueprints`

Repeatable establishment configuration

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `code` | text | no |  |
| `title` | text | no |  |

**Unique keys:** owner_id, code

**Business constraints:** See cross-domain invariants.

**Verbs:** author, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** owner_id

## `deployment_blueprint_versions`

Published setup plan for offerings, requirements and launch tasks

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `blueprint_id` | uuid | no | deployment_blueprints.id |
| `revision` | integer | no |  |
| `state` | text | no |  draft, published, retired |
| `configuration` | jsonb | no |  |

**Unique keys:** blueprint_id, revision

**Business constraints:** revision >= 1; validate typed component references; immutable release.

**Structured constraint candidates:**

- `deployment_blueprint_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** publish

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** blueprint_id

## `blueprint_offerings`

Pinned offering included in a blueprint

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `blueprint_version_id` | uuid | no | deployment_blueprint_versions.id |
| `offering_version_id` | uuid | no | offering_versions.id |

**Unique keys:** blueprint_version_id, offering_version_id

**Business constraints:** See cross-domain invariants.

**Verbs:** include

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** blueprint_version_id, offering_version_id

## `blueprint_launches`

Application of a blueprint to existing canonical launch workflow

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `version_id` | uuid | no | deployment_blueprint_versions.id |
| `launch_id` | uuid | no | launch_workflows.id |
| `applied_by` | uuid | no | persons.id |
| `applied_at` | timestamptz | no |  |

**Unique keys:** version_id, launch_id

**Business constraints:** Idempotent application; no duplicate site or operating authorization.

**Verbs:** apply

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** version_id, launch_id, applied_by

## `marketing_packages`

Branded recruitment collateral collection

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `site_id` | uuid | yes | sites.id |
| `title` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** author, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** owner_id, site_id

## `marketing_package_releases`

Approved branded collateral and output manifest

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `package_id` | uuid | no | marketing_packages.id |
| `brand_version_id` | uuid | no | brand_versions.id |
| `revision` | integer | no |  |
| `approved_by` | uuid | yes | persons.id |
| `state` | text | no |  draft, published, retired |
| `content` | jsonb | no |  |

**Unique keys:** package_id, revision

**Business constraints:** revision >= 1; release pins content and brand; validate rights and claims.

**Structured constraint candidates:**

- `marketing_package_releases_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** publish

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** package_id, brand_version_id, approved_by

## `marketing_package_artifacts`

Generated artifact in a released package

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `release_id` | uuid | no | marketing_package_releases.id |
| `asset_id` | uuid | no | assets.id |
| `format` | text | no |  pdf, image, document, presentation, other |

**Unique keys:** release_id, asset_id

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `marketing_package_artifacts_format_allowed` (check): {"expression": "format IN ('pdf', 'image', 'document', 'presentation', 'other')"}

**Verbs:** generate

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** release_id, asset_id

## `safeguarding_reports`

Confidential intake, including anonymous reporting

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `case_id` | uuid | yes | safeguarding_cases.id |
| `reporter_id` | uuid | yes | persons.id |
| `mode` | text | no |  identified, confidential, anonymous |
| `report` | jsonb | no |  |
| `received_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Anonymous and confidential modes forbid reporter_id here; restricted escrow only for confidential reports.

**Structured constraint candidates:**

- `safeguarding_reports_mode_allowed` (check): {"expression": "mode IN ('identified', 'confidential', 'anonymous')"}

**Verbs:** receive, triage

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** operation_id, case_id, reporter_id

## `safeguarding_report_identity`

Separately protected identity of confidential reporter

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `report_id` | uuid | no | safeguarding_reports.id |
| `person_id` | uuid | no | persons.id |

**Unique keys:** report_id

**Business constraints:** Confidential mode only; access distinct from case access.

**Verbs:** record, authorized resolve

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** report_id, person_id

## `safeguarding_case_access`

Purpose-specific case assignment/access grant

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `case_id` | uuid | no | safeguarding_cases.id |
| `person_id` | uuid | no | persons.id |
| `granted_by` | uuid | no | persons.id |
| `purpose` | text | no |  case_owner, investigator, reviewer, support |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Authorized case grant plus appropriate role; no generic institutional tag grants this access.

**Structured constraint candidates:**

- `safeguarding_case_access_purpose_allowed` (check): {"expression": "purpose IN ('case_owner', 'investigator', 'reviewer', 'support')"}

**Verbs:** assign, revoke

**History:** Stable record; audit consequential changes.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** case_id, person_id, granted_by

## `safeguarding_evidence`

Restricted case evidence with document version lineage

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `case_id` | uuid | no | safeguarding_cases.id |
| `document_version_id` | uuid | no | document_versions.id |
| `recorded_by` | uuid | no | persons.id |
| `recorded_at` | timestamptz | no |  |

**Unique keys:** case_id, document_version_id

**Business constraints:** Document permission no broader than case; escrow data separately protected.

**Verbs:** attach, review

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** case_id, document_version_id, recorded_by

## `safeguarding_external_reports`

External agency reporting record and follow-up

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `case_id` | uuid | no | safeguarding_cases.id |
| `reporter_id` | uuid | no | persons.id |
| `agency` | text | no |  |
| `reference` | text | yes |  |
| `occurred_at` | timestamptz | no |  |
| `status` | text | no |  prepared, submitted, acknowledged, corrected |
| `evidence_id` | uuid | yes | document_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** No automatic family or partner disclosure; preserve original report evidence.

**Structured constraint candidates:**

- `safeguarding_external_reports_status_allowed` (check): {"expression": "status IN ('prepared', 'submitted', 'acknowledged', 'corrected')"}

**Verbs:** prepare, submit, acknowledge

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** case_id, reporter_id, evidence_id

## `website_form_versions`

Pinned question and consent text for public form

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `form_id` | uuid | no | website_forms.id |
| `revision` | integer | no |  |
| `configuration` | jsonb | no |  |
| `consent_text` | text | yes |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** form_id, revision

**Business constraints:** revision >= 1; freeze publication.

**Structured constraint candidates:**

- `website_form_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** publish

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** form_id

## `qualification_decision_evidence`

Evidence pinned by qualification review

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `decision_id` | uuid | no | qualification_decisions.id |
| `evidence_id` | uuid | no | qualification_review_evidence.id |

**Unique keys:** decision_id, evidence_id

**Business constraints:** Evidence belongs to application and applicable criterion; freeze with decision.

**Verbs:** pin

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** decision_id, evidence_id

## `feedback_items`

Scoped operational feedback and follow-up

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `scope_id` | uuid | no | entity_refs.id |
| `author_id` | uuid | yes | persons.id |
| `survey_response_id` | uuid | yes | survey_responses.id |
| `task_id` | uuid | yes | work_tasks.id |
| `category` | text | no |  |
| `body` | text | no |  |
| `state` | text | no |  open, in_review, resolved, closed |

**Unique keys:** See business constraints.

**Business constraints:** Anonymous survey response cannot be linked to identified author; protected safeguarding intake uses dedicated model.

**Structured constraint candidates:**

- `feedback_items_state_allowed` (check): {"expression": "state IN ('open', 'in_review', 'resolved', 'closed')"}

**Verbs:** record, triage, resolve

**History:** Stable record; audit consequential changes.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** scope_id, author_id, survey_response_id, task_id

## `publication_review_decisions`

Independent review of public website or marketing claims

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `website_revision_id` | uuid | yes | website_revisions.id |
| `marketing_release_id` | uuid | yes | marketing_package_releases.id |
| `reviewer_id` | uuid | no | persons.id |
| `decision` | text | no |  approved, rejected, withdrawn |
| `claim_key` | text | no |  |
| `evidence_id` | uuid | yes | document_versions.id |
| `decided_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one revision/release; claim key identifies immutable claim; valid reviewer authority independent of site editor; revoked claims cannot be newly published.

**Structured constraint candidates:**

- `publication_review_decisions_decision_allowed` (check): {"expression": "decision IN ('approved', 'rejected', 'withdrawn')"}

**Verbs:** review, withdraw

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** website_revision_id, marketing_release_id, reviewer_id, evidence_id

## `assurance_cases`

Operational quality/control finding and remediation context

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `subject_id` | uuid | no | entity_refs.id |
| `requirement_version_id` | uuid | yes | requirement_versions.id |
| `evaluation_id` | uuid | yes | requirement_evaluations.id |
| `state` | text | no |  open, investigating, remediating, resolved, closed |
| `severity` | text | no |  low, medium, high, critical |
| `summary` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Use shared requirement evaluations as control determinations; tasks and evidence link via case tasks; safeguarding uses separate restricted cases.

**Structured constraint candidates:**

- `assurance_cases_state_allowed` (check): {"expression": "state IN ('open', 'investigating', 'remediating', 'resolved', 'closed')"}
- `assurance_cases_severity_allowed` (check): {"expression": "severity IN ('low', 'medium', 'high', 'critical')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** owner_id, subject_id, requirement_version_id, evaluation_id

## `assurance_case_tasks`

Shared remediation task linked to assurance finding

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `case_id` | uuid | no | assurance_cases.id |
| `task_id` | uuid | no | work_tasks.id |

**Unique keys:** case_id, task_id

**Business constraints:** Case closure requires verified remediation evidence and reviewer decision.

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** case_id, task_id

## `requirement_exceptions`

Authorized and time-bound exception to requirement applicability

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `requirement_version_id` | uuid | no | requirement_versions.id |
| `subject_id` | uuid | no | entity_refs.id |
| `actor_id` | uuid | no | persons.id |
| `evidence_id` | uuid | no | document_versions.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | no |  |
| `reason` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Exception only if permitted by governing policy; cannot override mandatory legal/safety obligations.

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** requirement_version_id, subject_id, actor_id, evidence_id

## `jurisdiction_profiles`

Versioned reviewed jurisdiction requirements and source evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `jurisdiction_id` | uuid | no | jurisdictions.id |
| `revision` | integer | no |  |
| `profile` | jsonb | no |  |
| `evidence_id` | uuid | no | document_versions.id |
| `reviewer_id` | uuid | no | persons.id |
| `effective_at` | timestamptz | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** jurisdiction_id, revision

**Business constraints:** Published profile immutable; legal sources retained and independently verified; no automatic authorization.

**Structured constraint candidates:**

- `jurisdiction_profiles_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** jurisdiction_id, evidence_id, reviewer_id

