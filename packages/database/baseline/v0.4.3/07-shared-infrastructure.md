# 07 Shared infrastructure — V0.4.3

4 tables. Generated from the canonical JSON; proposed constraints, not deployed. Cross-domain targets are in the other dictionaries.

## `documents`

Managed information asset

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `title` | text | no |  |
| `classification` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `document_versions`

Immutable document content

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `document_id` | uuid | no | documents.id |
| `revision` | integer | no |  |
| `asset_id` | uuid | no | assets.id |
| `digest` | text | no |  |

**Unique keys:** document_id, revision

**Business constraints:** revision >= 1.

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** document_id, asset_id

## `audit_events`

Consequential change evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `actor_id` | uuid | yes | persons.id |
| `scope_id` | uuid | yes | entity_refs.id |
| `action` | text | no |  |
| `object_type` | text | no |  |
| `object_id` | uuid | no |  |
| `occurred_at` | timestamptz | no |  |
| `details` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** actor_id, scope_id

## `domain_events`

Business event and transactional outbox

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `scope_id` | uuid | yes | entity_refs.id |
| `event_kind` | text | no |  |
| `aggregate_type` | text | no |  |
| `aggregate_id` | uuid | no |  |
| `occurred_at` | timestamptz | no |  |
| `payload` | jsonb | no |  |
| `published_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** scope_id

