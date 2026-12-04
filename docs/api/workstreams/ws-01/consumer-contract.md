# WS-01 consumer contract

Organization, staff, network, tag, and guardian calls go through the generated SDK in `packages/sdk`. The host is the existing Fastify API. Routes do not accept SQL, an actor id, or a raw session digest.

## Authentication and scope

Send the opaque session credential from `createAuthSession`. Commands also require the caller to be acting as themselves. `X-Becomuna-Organization` must match the organization in the path when it is sent. An organization the caller cannot see, including a forged header, is `404`.

## Idempotency

The resource id in the body is the idempotency key. The same id and the same payload returns the current resource. The same id with a different payload is `409` `conflict`. When `Idempotency-Key` is sent, it must equal that resource id.

`bindStaffIdentity` requires `id`, `personId`, and `idToken`. The API verifies `idToken` with the existing `jwtVerify` path and stores that issuer and subject. The request does not accept an issuer or subject. The caller must cover a pending invitation for that person, and the account must be `pending`. A new identity for an already-active account is `404`, and the stored identity rows are unchanged. An exact replay of the same identity id, issuer, and subject returns the current binding and writes nothing. A repeated id with a different verified subject is `409`. Role acceptance does not set `person_contacts.verified_at`. A verified token email sets that timestamp only when it matches the invitation address.

## Errors

| Status | Code                          | When                                               |
| ------ | ----------------------------- | -------------------------------------------------- |
| 401    | unauthenticated               | Missing or rejected credential                     |
| 403    | forbidden or context_required | Authenticated caller lacks a command context       |
| 404    | not_found                     | Concealed denial, including insufficient privilege |
| 409    | conflict or conflict_revision | Payload or uniqueness conflict                     |
| 422    | invalid_precondition          | The operation is not valid for the current state   |
| 400    | invalid_request               | Malformed input                                    |

Collections use `{ items, nextCursor }`.

## Commands

| operationId                  | Method and path                                                                          | Database command                |
| ---------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------- |
| listOrganizations            | GET /api/v1/organizations                                                                | list_organizations              |
| createOrganization           | POST /api/v1/organizations                                                               | establish_organization          |
| getOrganization              | GET /api/v1/organizations/{organizationId}                                               | get_organization                |
| createOperation              | POST /api/v1/organizations/{organizationId}/operations                                   | establish_operation             |
| listOperations               | GET /api/v1/organizations/{organizationId}/operations                                    | list_operations                 |
| createSite                   | POST /api/v1/organizations/{organizationId}/sites                                        | establish_site                  |
| listSites                    | GET /api/v1/organizations/{organizationId}/sites                                         | list_sites                      |
| createSpace                  | POST /api/v1/organizations/{organizationId}/spaces                                       | establish_space                 |
| createStaffInvitation        | POST /api/v1/organizations/{organizationId}/invitations                                  | invite_staff                    |
| bindStaffIdentity            | POST /api/v1/organizations/{organizationId}/identity-bindings                            | bind_staff_identity             |
| acceptRoleAssignment         | POST /api/v1/role-assignments/{assignmentId}/acceptance                                  | accept_role_assignment          |
| revokeRoleAssignment         | POST /api/v1/role-assignments/{assignmentId}/revocation                                  | revoke_role_assignment          |
| assignRole                   | POST /api/v1/organizations/{organizationId}/role-assignments                             | assign_role                     |
| listOrganizationPeople       | GET /api/v1/organizations/{organizationId}/people?name&roleCode                          | list_people                     |
| listRoleAssignments          | GET /api/v1/organizations/{organizationId}/role-assignments                              | list_role_assignments           |
| createNetwork                | POST /api/v1/organizations/{organizationId}/networks                                     | establish_network               |
| proposeAffiliation           | POST /api/v1/affiliations                                                                | propose_affiliation             |
| acceptAffiliation            | POST /api/v1/affiliations/{relationshipId}/acceptance                                    | accept_affiliation              |
| revokeAffiliation            | POST /api/v1/affiliations/{relationshipId}/revocation                                    | revoke_affiliation              |
| listAffiliations             | GET /api/v1/organizations/{organizationId}/affiliations                                  | list_affiliations               |
| createTag                    | POST /api/v1/organizations/{organizationId}/tags                                         | establish_tag                   |
| assignTag                    | POST /api/v1/organizations/{organizationId}/tag-assignments                              | assign_tag                      |
| removeTagAssignment          | DELETE /api/v1/organizations/{organizationId}/tag-assignments/{entityTagId}              | remove_tag                      |
| listOrganizationRecords      | GET /api/v1/organizations/{organizationId}/records                                       | list_records                    |
| setChannelChoice             | PUT /api/v1/me/channel-choices                                                           | set_channel_choice              |
| listChannelChoices           | GET /api/v1/me/channel-choices                                                           | list_channel_choices            |
| getOrganizationAccount       | GET /api/v1/organizations/{organizationId}/accounts/{personId}                           | organization_account            |
| disableOrganizationAccount   | POST /api/v1/organizations/{organizationId}/accounts/{personId}/disable                  | suspend_organization_access     |
| enableOrganizationAccount    | POST /api/v1/organizations/{organizationId}/accounts/{personId}/enable                   | restore_organization_access     |
| setGlobalAccountStatus       | POST /api/v1/account-administration/{personId}/status                                    | set_account_status              |
| establishGuardianAuthority   | POST /api/v1/organizations/{organizationId}/guardian-authorities                         | establish_guardian_authority    |
| upsertPersonOperationProfile | PUT /api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId} | upsert_person_operation_profile |
| listPersonOperationProfiles  | GET /api/v1/organizations/{organizationId}/operations/{operationId}/profiles             | list_person_operation_profiles  |
| listGuardianAuthorities      | GET /api/v1/guardian-authorities                                                         | my_guardian_authorities         |
| revokeGuardianAuthority      | POST /api/v1/guardian-authorities/{authorityId}/revocation                               | revoke_guardian_authority       |

`bindStaffIdentity` does not return the subject. Account status responses do not return tokens or secrets. `listDependents` remains the conference projection.

## Permissions

`platform_operator` holds `establish_organization` and `administer_accounts`. Creating an organization grants the actor `organization_administrator` on that organization only. `manage_organization` and `read_directory` apply through `scope_covers`: an organization assignment covers the organization, and an operation, site, network, or class assignment covers only that scope and the resources it contains. A site linked by a live `operation_sites` row is visible to that operation.

The same invitation and assignment commands provision `teacher`, `registrar`, `room_facilitator`, `site_leader`, `learner`, `guardian`, `partner_administrator`, and `organization_administrator`. Teacher must already exist. Registrar receives `read_directory` at organization, operation, site, or network scope. Site leader receives `manage_organization` at site scope only. Learner receives `read_learner`. Guardian receives `guardian_relationship` and is linked to a dependent by `establishGuardianAuthority`. Partner administrator receives organization-scoped `read_directory` and `coordinate_partner`, not `manage_organization`. Tags and affiliations do not grant permissions.

Organization disable returns `access: suspended` and the unchanged account status. It revokes covered role assignments. Enable does not restore those assignments; the response is `422` `invalid_precondition`, and access returns by a new role assignment. Global account status is `setGlobalAccountStatus`. An administrator of another organization receives `404` for both suspension and global disable.

`listOrganizationPeople` filters the covered directory with optional `name` prefix and `roleCode`. Birth date on a person-operation profile is null for a directory reader who does not manage the operation or a linked site.

## Downstream use

WS-00 and WS-02 take main `559c0917da6f4d11f5f1c7c973b44dbadf4c13bd`. Migration `0005-identity-binding` is deployed on primary `becomuna_v1`; at that historical acceptance the next migration was `0006`. Current numbering is owned by [WS-00](../WS-00.md) and the migration manifest. WS-02 uses organization, operation, and site scope, the registrar directory, learner and guardian provisioning, guardian authority ids, and person-operation local identifiers. Learner and guardian provisioning uses the same invitation command. `bindStaffIdentity` requires `idToken`, a pending account, and a covered pending invitation, and it stores the verified issuer and subject exactly. WS-03 uses teacher, room facilitator, and class scope. WS-05 uses guardian authority scope. WS-06 uses site leader and partner administrator scope. WS-07 reads `communication_preferences` and owns delivery. WS-08 and WS-09 use partner administrator and network scope. This workstream does not own enrollment, launch, notification delivery, or financial rules. Production acceptance still requires verified invitation fulfillment and live identity-provider integration.

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `organizations`: Institution identity, not an enrollment or partner count. Use site ownership and operation operator relationships separately. Source fields: `id`, `created_at`, `status`.
- `sites`: One physical or virtual delivery location. Retain site timezone for local-date facts. Source fields: `id`, `owner_id`, `timezone`, `kind`, `status`.
- `operations`: Accountable operation; resolve site through explicit operation-site membership rather than guessing from organization. Source fields: `id`, `operator_id`, `kind`, `status`.
- `relationships`: One typed institutional relationship decision with effective interval. Distinguish proposed, accepted and revoked. Source fields: `id`, `source_id`, `target_id`, `type_id`, `state`, `valid_from`, `valid_to`, `proposed_by`, `accepted_by`.
- `entity_tags`: Classification membership, not an authorization or an accepted partnership. Source fields: `id`, `entity_id`, `tag_id`, `created_at`.
- `role_assignments`: Temporal scoped authority; current actor access must be independently resolved at read time. Source fields: `id`, `person_id`, `role_id`, `scope_id`, `valid_from`, `valid_to`, `revoked_at`.
- `guardian_authorities`: Restricted purpose-specific relationship, never a general reporting dimension. Source fields: `id`, `guardian_id`, `dependent_id`, `scope`, `valid_from`, `valid_to`, `revoked_at`.
- `consents`: One historical purpose-specific decision. Resolve the scope/controller through consent_scopes and never infer current consent from a historical grant. Source fields: `id`, `subject_id`, `actor_id`, `consent_scope_id`, `policy_revision`, `decision`, `recorded_at`, `is_current`, `supersedes_id`, `expires_at`.

Use audit_events for attributable changes and role/relationship temporal validity; account credentials, auth session digests, identities, contact addresses and restricted person-operation profile data are excluded from broad reporting. Tag/network membership does not grant report access.
