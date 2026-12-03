# 01 Foundation — V0.4.3

35 tables. Generated from the canonical JSON; proposed constraints, not deployed. Cross-domain targets are in the other dictionaries.

## `persons`

Canonical human identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `given_name` | text | no |  |
| `family_name` | text | no |  |
| `preferred_name` | text | yes |  |
| `birth_date` | date | yes |  |
| `status` | text | no |  active, inactive, anonymized |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `persons_status_allowed` (check): {"expression": "status IN ('active', 'inactive', 'anonymized')"}

**Verbs:** register, correct, deactivate

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `person_contacts`

Verified contact point

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `kind` | text | no |  email, phone, mailing_address |
| `value` | text | no |  |
| `verified_at` | timestamptz | yes |  |

**Unique keys:** person_id, kind, value

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `person_contacts_kind_allowed` (check): {"expression": "kind IN ('email', 'phone', 'mailing_address')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id

## `accounts`

Authentication principal

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `status` | text | no |  pending, active, disabled |
| `disabled_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `accounts_status_allowed` (check): {"expression": "status IN ('pending', 'active', 'disabled')"}

**Verbs:** activate, disable

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `auth_identities`

External identity binding

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `account_id` | uuid | no | accounts.id |
| `issuer` | text | no |  |
| `subject` | text | no |  |

**Unique keys:** issuer, subject

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** account_id

## `account_person_grants`

Explicit account access to person context

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `account_id` | uuid | no | accounts.id |
| `person_id` | uuid | no | persons.id |
| `grant_kind` | text | no |  self, delegated_representation |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Structured constraint candidates:**

- `account_person_grants_grant_kind_allowed` (check): {"expression": "grant_kind IN ('self', 'delegated_representation')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** account_id, person_id

## `auth_sessions`

Revocable session metadata

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `account_id` | uuid | no | accounts.id |
| `token_digest` | text | no |  |
| `expires_at` | timestamptz | no |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** token_digest

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** account_id

## `households`

Family grouping

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `name` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `household_memberships`

Family grouping membership

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `household_id` | uuid | no | households.id |
| `person_id` | uuid | no | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** household_id, person_id

## `person_relationships`

Personal relationship, not access

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `related_person_id` | uuid | no | persons.id |
| `kind` | text | no |  parent, guardian, sibling, spouse, dependent, emergency_contact, other |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Structured constraint candidates:**

- `person_relationships_kind_allowed` (check): {"expression": "kind IN ('parent', 'guardian', 'sibling', 'spouse', 'dependent', 'emergency_contact', 'other')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id, related_person_id

## `guardian_authorities`

Verified guardian authority

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `guardian_id` | uuid | no | persons.id |
| `dependent_id` | uuid | no | persons.id |
| `scope` | jsonb | no |  |
| `verified_by` | uuid | no | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Verifier must have applicable permission and scope; no self-approval without independent policy authorization.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** guardian_id, dependent_id, verified_by

## `consents`

Purpose-specific consent decision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `subject_id` | uuid | no | persons.id |
| `actor_id` | uuid | no | persons.id |
| `purpose` | text | no |  |
| `policy_revision` | text | no |  |
| `decision` | text | no |  granted, denied, revoked |
| `recorded_at` | timestamptz | no |  |
| `is_current` | boolean | no |  default true |
| `supersedes_id` | uuid | yes | consents.id |
| `expires_at` | timestamptz | yes |  |
| `consent_scope_id` | uuid | no | consent_scopes.id |

**Unique keys:** supersedes_id; subject_id, consent_scope_id, id

**Business constraints:** Partial UNIQUE(subject_id,consent_scope_id) WHERE is_current; scope identifies a specific processing purpose. Unique root on same key WHERE supersedes_id IS NULL. Withdrawal is a new revoked decision; atomically replace head; verify actor authority. Expired consent does not authorize processing. Current and root uniqueness use subject_id,consent_scope_id rather than broad purpose; immutable scope; policy revision must match. is_current denotes latest decision, not valid permission. Effective consent requires is_current AND decision = granted AND (expires_at IS NULL OR as_of < expires_at). Expired head remains current; renew or withdraw by locking and replacing the head with a successor, without a job. Never infer revocation by expiry. Atomic correction locks the head, changes only its current flag and inserts a successor with the same business key; reject cycles and changes to immutable evidence. Partial uniqueness alone guarantees at most one, not existence of a current head; transaction/deferred verification required.

**Structured constraint candidates:**

- `consents_expiry_order` (check): {"expression": "expires_at IS NULL OR expires_at > recorded_at"}
- `consents_one_root` (partial_unique): {"columns": ["subject_id", "consent_scope_id"], "predicate": "supersedes_id IS NULL"}
- `consents_one_current` (partial_unique): {"columns": ["subject_id", "consent_scope_id"], "predicate": "is_current"}
- `consents_not_self_superseding` (check): {"expression": "supersedes_id IS NULL OR supersedes_id <> id"}
- `consents_predecessor_same_key` (foreign_key): {"columns": ["subject_id", "consent_scope_id", "supersedes_id"], "target_table": "consents", "target_columns": ["subject_id", "consent_scope_id", "id"]}
- `consents_decision_allowed` (check): {"expression": "decision IN ('granted', 'denied', 'revoked')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable decision payload; atomic current-head replacement; retained predecessor lineage.

**Security:** Restricted; subject, authorized representative and purpose-bound staff; audited reads.

**Index candidates:** subject_id, actor_id

## `organizations`

Institutional identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `name` | text | no |  |
| `legal_name` | text | yes |  |
| `status` | text | no |  draft, active, suspended, retired |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `organizations_status_allowed` (check): {"expression": "status IN ('draft', 'active', 'suspended', 'retired')"}

**Verbs:** establish, activate, suspend

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `sites`

Physical or virtual delivery location

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `name` | text | no |  |
| `kind` | text | no |  physical, virtual |
| `timezone` | text | no |  |
| `address` | jsonb | yes |  |
| `status` | text | no |  draft, active, suspended, closed |
| `owner_id` | uuid | no | organizations.id |

**Unique keys:** See business constraints.

**Business constraints:** kind in physical, virtual; physical address requirements defined by authorization policy. Accountable owner independent of hosting relationships; changes audited; no inferred academic authority.

**Structured constraint candidates:**

- `sites_kind_allowed` (check): {"expression": "kind IN ('physical', 'virtual')"}
- `sites_status_allowed` (check): {"expression": "status IN ('draft', 'active', 'suspended', 'closed')"}

**Verbs:** establish, qualify, open, close

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `operations`

Accountable educational operation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operator_id` | uuid | no | organizations.id |
| `name` | text | no |  |
| `kind` | text | no |  school, community_learning, workforce_training, adult_learning, youth_learning, online_learning, other |
| `status` | text | no |  proposed, authorized, active, suspended, closed |

**Unique keys:** See business constraints.

**Business constraints:** kind is classification, not capability gate.

**Structured constraint candidates:**

- `operations_kind_allowed` (check): {"expression": "kind IN ('school', 'community_learning', 'workforce_training', 'adult_learning', 'youth_learning', 'online_learning', 'other')"}
- `operations_status_allowed` (check): {"expression": "status IN ('proposed', 'authorized', 'active', 'suspended', 'closed')"}

**Verbs:** establish, authorize, activate, suspend, close

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operator_id

## `site_organizations`

Site ownership or host relationship

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `site_id` | uuid | no | sites.id |
| `organization_id` | uuid | no | organizations.id |
| `role` | text | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** site_id, organization_id

## `operation_sites`

Approved delivery locations

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `site_id` | uuid | no | sites.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, site_id

## `operation_authorities`

Institutional responsibility assignment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `organization_id` | uuid | no | organizations.id |
| `role` | text | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, organization_id

## `spaces`

Physical facility resource

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `site_id` | uuid | no | sites.id |
| `name` | text | no |  |
| `capacity` | integer | yes |  |
| `kind` | text | no |  classroom, hall, lab, office, outdoor, virtual, other |
| `status` | text | no |  active, unavailable, retired |

**Unique keys:** See business constraints.

**Business constraints:** capacity >= 0 when supplied.

**Structured constraint candidates:**

- `spaces_kind_allowed` (check): {"expression": "kind IN ('classroom', 'hall', 'lab', 'office', 'outdoor', 'virtual', 'other')"}
- `spaces_status_allowed` (check): {"expression": "status IN ('active', 'unavailable', 'retired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** site_id

## `capabilities`

Controlled product capability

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

## `operation_capabilities`

Capability activation independent of approval

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `capability_id` | uuid | no | capabilities.id |
| `enabled` | boolean | no |  |

**Unique keys:** operation_id, capability_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, capability_id

## `networks`

Named governed collaboration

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

- `networks_status_allowed` (check): {"expression": "status IN ('draft', 'active', 'retired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `entity_refs`

Typed registry for flexible association only

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `organization_id` | uuid | yes | organizations.id |
| `site_id` | uuid | yes | sites.id |
| `operation_id` | uuid | yes | operations.id |
| `network_id` | uuid | yes | networks.id |
| `program_id` | uuid | yes | programs.id |
| `offering_id` | uuid | yes | offerings.id |
| `deployment_id` | uuid | yes | deployments.id |
| `class_id` | uuid | yes | classes.id |
| `initiative_id` | uuid | yes | initiatives.id |
| `kind` | text | no |  organization, site, operation, network, program, offering, deployment, class, initiative |

**Unique keys:** See business constraints.

**Business constraints:** Two named CHECKs enforce exactly one endpoint and matching kind; separate unique indexes guarantee one reusable registry reference per underlying entity. One reusable registry row per business entity; partial UNIQUE index per non-null endpoint FK. References to entity_refs.id are many-to-one; never create duplicate references per use.

**Structured constraint candidates:**

- `entity_refs_exactly_one_endpoint` (check): {"expression": "num_nonnulls(organization_id, site_id, operation_id, network_id, program_id, offering_id, deployment_id, class_id, initiative_id) = 1"}
- `entity_refs_kind_matches_endpoint` (check): {"expression": "(kind = 'organization' AND organization_id IS NOT NULL) OR (kind = 'site' AND site_id IS NOT NULL) OR (kind = 'operation' AND operation_id IS NOT NULL) OR (kind = 'network' AND network_id IS NOT NULL) OR (kind = 'program' AND program_id IS NOT NULL) OR (kind = 'offering' AND offering_id IS NOT NULL) OR (kind = 'deployment' AND deployment_id IS NOT NULL) OR (kind = 'class' AND class_id IS NOT NULL) OR (kind = 'initiative' AND initiative_id IS NOT NULL)"}
- `entity_refs_organization_id_unique` (partial_unique): {"columns": ["organization_id"], "predicate": "organization_id IS NOT NULL"}
- `entity_refs_site_id_unique` (partial_unique): {"columns": ["site_id"], "predicate": "site_id IS NOT NULL"}
- `entity_refs_operation_id_unique` (partial_unique): {"columns": ["operation_id"], "predicate": "operation_id IS NOT NULL"}
- `entity_refs_network_id_unique` (partial_unique): {"columns": ["network_id"], "predicate": "network_id IS NOT NULL"}
- `entity_refs_program_id_unique` (partial_unique): {"columns": ["program_id"], "predicate": "program_id IS NOT NULL"}
- `entity_refs_offering_id_unique` (partial_unique): {"columns": ["offering_id"], "predicate": "offering_id IS NOT NULL"}
- `entity_refs_deployment_id_unique` (partial_unique): {"columns": ["deployment_id"], "predicate": "deployment_id IS NOT NULL"}
- `entity_refs_class_id_unique` (partial_unique): {"columns": ["class_id"], "predicate": "class_id IS NOT NULL"}
- `entity_refs_initiative_id_unique` (partial_unique): {"columns": ["initiative_id"], "predicate": "initiative_id IS NOT NULL"}
- `entity_refs_kind_allowed` (check): {"expression": "kind IN ('organization', 'site', 'operation', 'network', 'program', 'offering', 'deployment', 'class', 'initiative')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** organization_id, site_id, operation_id, network_id, program_id, offering_id, deployment_id, class_id, initiative_id

## `relationship_types`

Allowed endpoint kinds and semantics

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `code` | text | no |  |
| `source_kind` | text | no |  organization, site, operation, network, program, offering, deployment, class, initiative |
| `target_kind` | text | no |  organization, site, operation, network, program, offering, deployment, class, initiative |
| `requires_acyclic` | boolean | no |  default false |

**Unique keys:** code, source_kind, target_kind

**Business constraints:** requires_acyclic controls cycle checking across effective directed edges of this relationship type; serialize hierarchy writes. Nonhierarchical reciprocal associations are permitted.

**Structured constraint candidates:**

- `relationship_types_source_kind_allowed` (check): {"expression": "source_kind IN ('organization', 'site', 'operation', 'network', 'program', 'offering', 'deployment', 'class', 'initiative')"}
- `relationship_types_target_kind_allowed` (check): {"expression": "target_kind IN ('organization', 'site', 'operation', 'network', 'program', 'offering', 'deployment', 'class', 'initiative')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `relationships`

Proposed or accepted institutional association

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `source_id` | uuid | no | entity_refs.id |
| `target_id` | uuid | no | entity_refs.id |
| `type_id` | uuid | no | relationship_types.id |
| `state` | text | no |  proposed, accepted, rejected, expired, revoked |
| `proposed_by` | uuid | no | persons.id |
| `accepted_by` | uuid | yes | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Source differs from target; endpoint kinds match relationship type; acceptance actor required for accepted state. Partial UNIQUE(source_id,target_id,type_id) WHERE state IN ('proposed','accepted'); expired accepted rows must transition before reproposal. Acceptance actor required when accepted. Endpoint kind validation and acyclic hierarchy types enforced transactionally; nonhierarchical associations may be reciprocal. Every authorization read filters accepted state AND valid_from <= as_of AND (valid_to IS NULL OR as_of < valid_to). Reproposal transaction locks the matching business key, transitions expired accepted rows to expired and inserts the new proposal. No expiry job is a prerequisite to denial. Acyclic edge changes require serialization across the hierarchy type.

**Structured constraint candidates:**

- `relationships_live_key` (partial_unique): {"columns": ["source_id", "target_id", "type_id"], "predicate": "state IN ('proposed','accepted')"}
- `relationships_distinct_endpoints` (check): {"expression": "source_id <> target_id"}
- `relationships_accepted_actor` (check): {"expression": "state <> 'accepted' OR accepted_by IS NOT NULL"}
- `relationships_state_allowed` (check): {"expression": "state IN ('proposed', 'accepted', 'rejected', 'expired', 'revoked')"}

**Verbs:** propose, accept, reject, revoke

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** source_id, target_id, type_id, proposed_by, accepted_by

## `relationship_agreements`

Accepted terms revisions

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `relationship_id` | uuid | no | relationships.id |
| `revision` | integer | no |  |
| `terms` | jsonb | no |  |
| `accepted_at` | timestamptz | no |  |
| `accepted_by` | uuid | no | persons.id |

**Unique keys:** relationship_id, revision

**Business constraints:** revision >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** relationship_id, accepted_by

## `roles`

Reusable responsibility definition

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

## `permissions`

Controlled action vocabulary

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `code` | text | no |  |

**Unique keys:** code

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** Evaluate query patterns.

## `role_permissions`

Permission membership

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `role_id` | uuid | no | roles.id |
| `permission_id` | uuid | no | permissions.id |

**Unique keys:** role_id, permission_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** role_id, permission_id

## `role_assignments`

Scoped operational role

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `role_id` | uuid | no | roles.id |
| `scope_id` | uuid | no | entity_refs.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Scope is an institutional/resource scope, never a person. Person-specific support/case access is explicit, purpose-bound and independent of account representation or guardianship.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id, role_id, scope_id

## `authority_grants`

Explicit delegated business authority

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `relationship_id` | uuid | no | relationships.id |
| `grantee_id` | uuid | no | organizations.id |
| `permission_id` | uuid | no | permissions.id |
| `scope_id` | uuid | no | entity_refs.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** relationship_id, grantee_id, permission_id, scope_id

## `reporting_grants`

Explicit partner disclosure scope

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `relationship_id` | uuid | no | relationships.id |
| `grantee_id` | uuid | no | organizations.id |
| `scope_id` | uuid | no | entity_refs.id |
| `aggregation` | text | no |  aggregate_only, pseudonymous, identifiable |
| `min_cell_size` | integer | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. min_cell_size >= 1.

**Structured constraint candidates:**

- `reporting_grants_aggregation_allowed` (check): {"expression": "aggregation IN ('aggregate_only', 'pseudonymous', 'identifiable')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** relationship_id, grantee_id, scope_id

## `reporting_grant_metrics`

Approved metric allowlist

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `grant_id` | uuid | no | reporting_grants.id |
| `metric_id` | uuid | no | metric_definitions.id |

**Unique keys:** grant_id, metric_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** grant_id, metric_id

## `tags`

Descriptive taxonomy

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `label` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `entity_tags`

Classification only

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `entity_id` | uuid | no | entity_refs.id |
| `tag_id` | uuid | no | tags.id |

**Unique keys:** entity_id, tag_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** entity_id, tag_id

## `consent_scopes`

Explicit processing purpose, controller and recipient

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `controller_id` | uuid | no | organizations.id |
| `recipient_id` | uuid | yes | organizations.id |
| `scope_id` | uuid | yes | entity_refs.id |
| `purpose` | text | no |  |
| `policy_version` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Canonical normalized unique business key with NULLS NOT DISTINCT; no implied disclosure.

**Verbs:** define, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** controller_id, recipient_id, scope_id

