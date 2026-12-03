# WS-01 consumer contract

Organization, staff, network, tag, and guardian calls go through the generated SDK in `packages/sdk`. The host is the existing Fastify API. Routes do not accept SQL, an actor id, or a raw session digest.

## Authentication and scope

Send the opaque session credential from `createAuthSession`. Commands also require the caller to be acting as themselves. `X-Becomuna-Organization` must match the organization in the path when it is sent. An organization the caller cannot see, including a forged header, is `404`.

## Idempotency

The resource id in the body is the idempotency key. The same id and the same payload returns the current resource. The same id with a different payload is `409` `conflict`. When `Idempotency-Key` is sent, it must equal that resource id.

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

| operationId                | Method and path                                                             | Database command          |
| -------------------------- | --------------------------------------------------------------------------- | ------------------------- |
| listOrganizations          | GET /api/v1/organizations                                                   | list_organizations        |
| createOrganization         | POST /api/v1/organizations                                                  | establish_organization    |
| getOrganization            | GET /api/v1/organizations/{organizationId}                                  | get_organization          |
| createOperation            | POST /api/v1/organizations/{organizationId}/operations                      | establish_operation       |
| listOperations             | GET /api/v1/organizations/{organizationId}/operations                       | list_operations           |
| createSite                 | POST /api/v1/organizations/{organizationId}/sites                           | establish_site            |
| listSites                  | GET /api/v1/organizations/{organizationId}/sites                            | list_sites                |
| createSpace                | POST /api/v1/organizations/{organizationId}/spaces                          | establish_space           |
| createStaffInvitation      | POST /api/v1/organizations/{organizationId}/invitations                     | invite_staff              |
| bindStaffIdentity          | POST /api/v1/organizations/{organizationId}/identity-bindings               | bind_staff_identity       |
| acceptRoleAssignment       | POST /api/v1/role-assignments/{assignmentId}/acceptance                     | accept_role_assignment    |
| revokeRoleAssignment       | POST /api/v1/role-assignments/{assignmentId}/revocation                     | revoke_role_assignment    |
| assignRole                 | POST /api/v1/organizations/{organizationId}/role-assignments                | assign_role               |
| listOrganizationPeople     | GET /api/v1/organizations/{organizationId}/people                           | list_people               |
| listRoleAssignments        | GET /api/v1/organizations/{organizationId}/role-assignments                 | list_role_assignments     |
| createNetwork              | POST /api/v1/organizations/{organizationId}/networks                        | establish_network         |
| proposeAffiliation         | POST /api/v1/affiliations                                                   | propose_affiliation       |
| acceptAffiliation          | POST /api/v1/affiliations/{relationshipId}/acceptance                       | accept_affiliation        |
| revokeAffiliation          | POST /api/v1/affiliations/{relationshipId}/revocation                       | revoke_affiliation        |
| listAffiliations           | GET /api/v1/organizations/{organizationId}/affiliations                     | list_affiliations         |
| createTag                  | POST /api/v1/organizations/{organizationId}/tags                            | establish_tag             |
| assignTag                  | POST /api/v1/organizations/{organizationId}/tag-assignments                 | assign_tag                |
| removeTagAssignment        | DELETE /api/v1/organizations/{organizationId}/tag-assignments/{entityTagId} | remove_tag                |
| listOrganizationRecords    | GET /api/v1/organizations/{organizationId}/records                          | list_records              |
| setChannelChoice           | PUT /api/v1/me/channel-choices                                              | set_channel_choice        |
| listChannelChoices         | GET /api/v1/me/channel-choices                                              | list_channel_choices      |
| getOrganizationAccount     | GET /api/v1/organizations/{organizationId}/accounts/{personId}              | organization_account      |
| disableOrganizationAccount | POST /api/v1/organizations/{organizationId}/accounts/{personId}/disable     | set_account_status        |
| enableOrganizationAccount  | POST /api/v1/organizations/{organizationId}/accounts/{personId}/enable      | set_account_status        |
| listGuardianAuthorities    | GET /api/v1/guardian-authorities                                            | my_guardian_authorities   |
| revokeGuardianAuthority    | POST /api/v1/guardian-authorities/{authorityId}/revocation                  | revoke_guardian_authority |

`bindStaffIdentity` does not return the subject. Account status responses do not return tokens or secrets. `listDependents` remains the conference projection.

## Permissions

`platform_operator` holds `establish_organization`. Creating an organization grants the actor `organization_administrator`, which holds `manage_organization` and `read_directory` only. Invitable roles are `teacher` and `registrar`. The teacher role must already exist. Registrar receives `read_directory`. Tags and affiliations do not grant permissions.

## Downstream use

WS-02 and WS-06 can use organization, operation, site, and space ids. WS-05 can use guardian authority ids and scope. WS-07 can read `communication_preferences` but owns delivery. WS-08 can use organization scope for a finance role. WS-09 can use entity refs, networks, affiliations, and tag assignments with their effective dates. This workstream does not own enrollment, launch, notification delivery, or financial rules.
