# WS-06 consumer contract

WS-06 owns bounded launch, task, requirement/evidence, qualification, brand, website publication, preview, public resolution, and Go Link contracts. Mutations cross only the canonical Fastify API and the restricted database commands generated in `0015-ws06-launch`.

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

## Task-history payload disposition

The stable task-history envelope is typed; `details` is action-specific
audit evidence. Task creation pins launch, title and state; assignee
changes pin previous and new assignee; dependency creation identifies
the prerequisite; completion pins previous and new state. These are
historical facts, not an editable task projection or a permission grant.
Consumers must interpret details by action and preserve unknown fields
rather than inferring current state. The owner command authorizes the
organization, operation, site and launch before reading audit records.

The expanded launch SDK scenario checks the six expected audit rows,
exact action-specific payloads against independently persisted evidence,
actor attribution, bounded three-page traversal and unrelated and
foreign actor denial. The rejected premature completion must not
produce a completion record. Pagination is by audit UUID, not
chronological order; display time is the separate occurrence timestamp.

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

## WS-09 operational source-fact handoff

The following is a schema-grounded inventory of authoritative operational facts, not a reporting API or a metric definition. Each row identity is the named table's primary key; the listed fields describe join keys, state, timestamps and correction lineage. Use the current canonical model, verified owner commands and authorized reporting contracts. Do not read protected tables directly from a browser or general-purpose reporting endpoint.

Each fact has a database `created_at` record timestamp; use the explicit effective, occurrence, submitted, issued or decided timestamp for its business time. Preserve UTC instants and site timezone for local dates. Resolve organization/operation/site/Class through the stated owner lineage and temporal associations, not by duplicating fact rows across every affiliation. Reporting freshness, as-of history, denominator rules, permitted dimensions and disclosure decisions belong to WS-09. Raw person/contact identifiers and sensitive payloads are restricted; use aggregate/authorized projections with applicable consent and reporting grants. No real provider delivery, verified contact time, credit or cash movement may be inferred from intent or client telemetry.

- `launch_workflows`: One establishment workflow; stage readiness is an operational projection, not proof of opening. Source fields: `id`, `operation_id`, `site_id`, `owner_id`, `state`, `created_at`.
- `work_tasks`: Task identity with scope; dependency and evidence state should come from owner contract. Source fields: `id`, `scope_id`, `launch_id`, `assignee_id`, `state`, `due_at`, `created_at`.
- `requirement_evaluations`: Evidence-backed requirement evaluation; select exact version and chronological correction as required. Source fields: `id`, `requirement_version_id`, `subject_id`, `actor_id`, `state`, `evaluated_at`.
- `requirement_evidence`: Version-pinned evidence link; document access remains separately authorized. Source fields: `id`, `evaluation_id`, `document_version_id`.
- `qualification_decisions`: Current or historical qualification determination; conditional is not approved operating authority. Source fields: `id`, `application_id`, `reviewer_id`, `decision`, `decided_at`, `valid_to`, `supersedes_id`, `is_current`.
- `operating_authorizations`: Independent approval and effective interval; cannot be inferred from publication or qualification. Source fields: `id`, `operation_id`, `issuer_id`, `jurisdiction_id`, `deployment_id`, `qualification_decision_id`, `state`, `valid_from`, `valid_to`.
- `website_publications`: Immutable public release with withdrawal history. Source fields: `id`, `website_revision_id`, `website_id`, `published_by`, `published_at`, `withdrawn_at`.
- `website_form_submissions`: Consented interest capture, not enrolled learner. Response body and contacts are restricted. Source fields: `id`, `form_id`, `form_version_id`, `prospect_id`, `consent_id`, `submitted_at`.

Resolve qualification application subject and site/operation ownership; publication, consented interest, qualification, operating authorization, enrollment availability and first actual delivery remain distinct. The formal-school-to-first-session composition still needs executable acceptance.
