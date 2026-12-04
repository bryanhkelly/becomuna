# WS-06 consumer contract

WS-06 owns bounded launch, task, requirement/evidence, qualification, brand, website publication, preview, public resolution, and Go Link contracts. Mutations cross only the canonical Fastify API and the restricted database commands generated in `0010-ws06-launch`.

## Scope and security

- Protected calls use the opaque session bearer and `X-Becomuna-Organization`, `X-Becomuna-Operation`, and `X-Becomuna-Site` selection.
- Preview resolution uses only `websitePreviewToken`; the token is purpose-bound, expires, and is revoked independently.
- Public website and Go Link operations declare `security: []`. They return only active publication snapshots and relative destinations.
- Preview and public operations never expose draft records through another route. A missing, expired, revoked, wrong-scope, or withdrawn resource is `404`.
- A preview token is not interchangeable with a bearer credential.

## Reusable WS-07 and WS-08 contract

Downstream consumers use `work_tasks`, published `requirement_versions`, `requirement_evaluations`, `requirement_evidence`, and launch readiness through these operations:

| operationId                    | Method and path                                            | Result                                               |
| ------------------------------ | ---------------------------------------------------------- | ---------------------------------------------------- |
| createLaunchTask               | POST launch `.../tasks`                                    | Scoped task identity and state                       |
| assignLaunchTask               | PUT `.../tasks/{taskId}/assignee`                          | Bounded assignee plus explicit expected head         |
| addLaunchTaskDependency        | POST `.../tasks/{taskId}/dependencies`                     | Acyclic prerequisite                                 |
| completeLaunchTask             | POST `.../tasks/{taskId}/completion`                       | Completion only when prerequisites are complete      |
| listLaunchTasks                | GET launch `.../tasks`                                     | Stable cursor page                                   |
| listLaunchTaskHistory          | GET launch `.../task-history`                              | Immutable actor/action history                       |
| publishSiteRequirement         | POST `/api/v1/organizations/{organizationId}/requirements` | Immutable requirement version                        |
| evaluateSiteRequirement        | POST site requirement evaluation                           | Evidence-backed state/version history                |
| listSiteRequirementEvaluations | GET site requirement evaluations                           | Stable cursor page                                   |
| getLaunchOverview              | GET launch `.../overview`                                  | Stage, blockers, next task and independent readiness |
| getLaunchReadiness             | GET launch `.../readiness`                                 | Task projection; not operating authority             |

WS-07 consumes a published `launch-package` as content metadata but retains sender, audience consent, campaign and delivery. WS-08 may use a launch task/evaluation for professional engagement assurance but does not write task prerequisites or requirements directly.

## Qualification and authorization

`publishSiteQualification` pins a published questionnaire and requirement versions. `createSiteQualificationApplication` preserves reassessment lineage. Evidence requests and submissions remain append-only. `decideSiteQualification` creates an immutable current decision; a conditional decision is not operating authority.

`grantSiteOperatingAuthorization` is a separate explicit command. Only an approved current qualification decision can support it. Publication does not grant authority, and operating authority does not enable enrollment.

## Website and publication

`publishSiteBrand` and website revisions pin immutable brand and template versions. The seven template metadata contracts are available from `listWebsiteTemplates`; no UI template is rendered by this API.

`createWebsitePreview` returns the shareable token once. Resolve it with `X-Becomuna-Preview-Token`. `revokeWebsitePreview` invalidates it without deleting history. `approveWebsiteRevision` records independent publication review. `publishWebsiteRevision` atomically withdraws the previous release and preserves the new immutable snapshot. `withdrawPublishedWebsite` removes public resolution without deleting the publication.

Website content may carry Site Story metadata, but public use requires the published revision and applicable media/consent evidence. The revision content projection is authoritative; no parallel Site Story store exists.

## Go Links

Go Link destinations must be relative paths. Absolute URLs, scheme-relative URLs and open redirects are rejected. Resolution returns a relative destination only while the website is actively published and the link is active and unexpired. Revocation or expiry yields `404`. The destination route remains responsible for bearer role authorization.

## Owner handoffs

| Owner seam | Consumed operation                                                                |
| ---------- | --------------------------------------------------------------------------------- |
| WS-01      | `createSite`, `createStaffInvitation`, role acceptance and scoped directory       |
| WS-02      | offering/catalog, `setClassRegistration`, `enrollInClass`                         |
| WS-03      | class occurrence and session delivery                                             |
| WS-07      | sender identity, campaign, delivery and consent execution                         |
| WS-08      | funding/entitlement evidence; no launch workflow ownership                        |
| WS-09      | qualification, requirement evaluation, publication and authorization source facts |

## Errors

The module uses the foundation `{ code, message, correlationId, details? }` envelope. `401 unauthenticated` covers missing session or purpose token, concealed scope denials are `404 not_found`, stale assignment heads and payload reuse are `409 conflict`/`conflict_revision`, and unmet evidence/prerequisites are `422 invalid_precondition`.
