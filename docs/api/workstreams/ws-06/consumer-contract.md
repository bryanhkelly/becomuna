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

## Retained business scope and acceptance

The following domain requirements, stable capability references and original scenario IDs are retained from the former parallel directive. They define business scope, not an active assignment or a claim that every scenario has passed. Current source, contracts and authorized integration state govern implementation. Review discrepancies rather than silently dropping a requirement. Original directive: [historical source](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/workstreams/ws-06/DIRECTIVE.md).

| Coordination item                                       | Contract                                                                                                                                                                                       |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capability/gap references                               | CAP-003, CAP-004, CAP-015; G07, G13, G14, G16; qualification and public lifecycle                                                                                                              |
| Dependencies                                            | WS-01 organization/site/team, WS-02 catalog/deployment/enrollment, WS-07 campaigns/notification intent; WS-08 funding/entitlement only where actual requirement                                |
| Single-writer module/component ownership                | launch/qualification, website/brand/publication, Go Link resolver; own reusable BIZ-06/07/08 task, requirements/evidence, versioned publication mechanisms only as justified (WS-07/08 reuse). |
| Existing operations/DB contracts to preserve or inspect | Existing organization/site, qualification, operating authorization, task/requirement and publication entities from model; inspect grants; no foundation launch route exists.                   |

## Owned business requirements

- Preserve Launch Studio V6.1 navigation and business lifecycle: Overview -> Establish -> Introduce -> Prepare -> Open. Implement stage summaries, readiness, next task and evidence. Establish site profile/information, programs/audiences, website/brand, facility questionnaire, qualification. Introduce Promote, Recruit Families, Interest Events and Who/What/Do/How packages, sender identity, Go Links via WS-07. Prepare Invite Team, Prepare Academics/catalog, opening/compliance, Publish Site, Enable Enrollment as distinct actions. Open only after valid authorization; run enrollment/sessions via their owners.
- Physical/virtual sites, K–12 where applicable plus adults and older adults, capabilities/jurisdiction program suitability, 20-question facility questionnaire per retained CAN OS evidence, resource needs/fulfillments, conditional approval/reassessment, invalidation when prerequisites change. Distinguish conditional fit from operating authorization, and publication from enrollment.
- Brand tokens, palette/typography/image slots and seven site templates as retained metadata, immutable brand versions, draft preview (shareable revocable link), publish/withdraw immutable website snapshot, public route resolver and forms, selected audience/program changes reflected in public content data. No UI/rendering. Go Links `/go/:code` with opaque code, expiry/revocation and role-aware authorized destinations; no open redirects. Site Story consent and provenance. Do not create duplicate template or announcement engine.
- Reuse existing tasks and requirements for assurance, not generic workflow platform; WS-07 uses these for engagement follow-up, WS-08 for professional engagement when appropriate. Implement only demanded reusable pieces.

### Retained inventory from the prior complete API directive

The following original requirements remain in scope subject to the ownership boundaries above; where they overlap another workstream, consume its public contract instead of rebuilding it. Treat actual retained legacy evidence and approved canonical model as the authority for specific policies.

**Original phase G**

Implement the previously established Launch Studio lifecycle, not just generic site CRUD. Use the current canonical workflow/task/requirement/qualification entities; no second workflow engine. Preserve independent readiness, qualification, publishing and enrollment decisions.

| Stage     | Required business capabilities                                                                                                                                                         |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview  | Scoped readiness, stage status, next tasks, blockers and evidence                                                                                                                      |
| Establish | Site profile/information, organization and operation, programs and audiences, website/brand configuration, facility questionnaire and qualification evidence                           |
| Introduce | Promote, recruit families, interest events, Who/What/Do/How communication packages, sender identities, audience capture, campaigns and Go Links                                        |
| Prepare   | Invite team and scoped roles, Prepare Academics/program catalog, curriculum/resource fit, opening/compliance, readiness decisions, Publish Site, Enable Enrollment as separate actions |
| Open      | Enrollment enabled only after valid operating authorization and applicable prerequisites; enroll learners, run sessions, track operational status                                      |

- Support physical/virtual sites, adult and older-adult audiences, programs selected by capabilities/jurisdiction, conditional qualification and requirement/evidence fulfillment, staff eligibility, invalidation when prerequisite evidence changes. A conditional approval does not authorize operations.
- Brand/site templates, palette/typography/image slot configuration, immutable brand/publication versions, draft content, revocable shareable preview, approve/publish/withdraw, public route resolver, published content and forms; future web templates are application work, not API-rendered UI. Distinguish website preview and published website; publication does not enable enrollment. Program/audience selections must influence website content data. Preserve consent for Site Story or equivalent published content. Go Link resolver uses opaque code, expiry/revocation, role-aware authorized destination, safe redirect policy.
- Execute: establish a new community site, choose program/audience, qualification/evidence review, team invitation, preview, publish, enable enrollment, admit first learner, schedule first session. Verify draft not publicly visible, revoked preview fails, publish alone does not open enrollment, and failed prerequisite blocks opening. Keep no manual DB shortcut for opening.

## Required executed SDK journeys

The following are minimum ordinary business journeys, not exhaustive endpoint lists. Use real synthetic roles and real persistence. Preserve previously verified references and map every missing retained verb to a test.

- **API-E2E-08 / WS06-01**: new community learning center, Establish profile/site/program/audience and qualification questionnaire/evidence, Introduce interest/campaign package, Prepare team invite/program/resource readiness, conditional decision resolution, preview/revoke, approve/publish, explicitly enable enrollment, first learner registers and first session scheduled via WS-02/03. Verify each persisted readiness/evidence/publication/authorization transition.

- **WS06-02**: publication alone leaves enrollment closed; missing/stale prerequisites block enable/open; conditional qualification not authority; revoked preview inaccessible, draft hidden publicly, withdrawal removes public access without erasing historical version. Test unrelated site leader/reviewer denial.

- **WS06-03**: change audience/program selection (including older adult), brand template/config and publish new version; public resolver exposes correct approved metadata only, prior snapshot reproducible; no unpublished media/PII/secret. Go Link correct destination under authorized role, revoke/expiry and unsafe redirect denied.

- **WS06-04**: licensed school qualification vs ordinary community site; only applicable obligations and program fit, evidence task/remediation history preserved. Consume common enrollment and communication contracts rather than shortcuts.

## Downstream handoff and boundaries

Hand public route and versioned brand/published content contracts to future app; WS-07 owns prospect/consent/campaign/send, WS-01 team/site records, WS-02 registration, WS-03 delivery; provide qualification/readiness/operating authorization and audience evidence to WS-09. Cross-domain business action must use owner interface, not direct table mutation.

## Launch workspace

Migration `0068-launch-foundation` adds private, site-scoped working material on top of the existing launch. All paths begin with the launch path `.../launches/{launchId}`. Every command requires the existing launch scope authority (`manage_organization`), and unauthorized and unknown records return the same refusal.

| Operation                                                             | Path below the launch                       | Meaning                                                               |
| --------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------- |
| openLaunchWorkspace, getLaunchWorkspace                               | `/workspace`                                | Create or resume eight workstreams; separate readiness answers        |
| appendLaunchInput, listLaunchInputs, getLaunchInput                   | `/inputs`                                   | Append-only text, web address or exact document version               |
| redactLaunchInput                                                     | `/inputs/{inputId}/redaction`               | Remove source text once; keep digest, actor, time and reason                 |
| getLaunchWorkstream                                                   | `/workstreams/{workstream}`                 | Current brief, decided paths, generation readiness, field definitions |
| transitionLaunchWorkstream                                            | `/workstreams/{workstream}/transitions`     | Finite state changes with review gates                                |
| reviseLaunchBrief, listLaunchBriefRevisions, getLaunchBriefRevision   | `/workstreams/{workstream}/brief-revisions` | Targeted typed changes; immutable history                             |
| approveLaunchDecisions, listLaunchDecisions, reconsiderLaunchDecision | `/workstreams/{workstream}/decisions`       | Human-approved choices and explicit reconsideration                   |
| submitLaunchProposal, listLaunchProposals, decideLaunchProposal       | `/workstreams/{workstream}/proposals`       | Proposed changes that affect nothing until a person applies them      |
| linkLaunchOutput, listLaunchOutputs                                   | `/workstreams/{workstream}/outputs`         | Lineage from an approved brief to an output another domain owns       |

Rules consumers can rely on:

- **Redaction limitation.** Migration 0068 removes raw content and source URI but retains the free-text input label. A forward database correction is tracked in [issue #149](https://github.com/bryanhkelly/becomuna/issues/149); do not treat this as complete removal of identifying input metadata.
- **Separate records.** Original input, private brief, proposal, approved decision and linked output are stored separately. A brief is never the authority for an institutional fact.
- **Typed fields.** `apps/api/src/modules/launch/workspace-contracts.ts` defines `launch-brief/v1` for each workstream. Clients read the same definitions from `getLaunchWorkstream`. Unsupported paths and values return `400` with field errors. Decision approval accepts only paths defined for the selected workstream. Input observation timestamps must identify dates in years 0001–9999 UTC.
- **Known, unknown and conflicted.** A known value states its basis: `source`, `inferred`, `recommended` or `user_confirmed`. A `source` basis needs evidence from retained input of the same launch. Evidence offsets count Unicode characters, not UTF-16 units.
- **Concurrency.** `expectedRevision` is the workstream revision. A stale value returns `409 conflict_revision`. An idempotency key with the same payload replays; with a different payload it returns `409 conflict`.
- **Protected decisions.** A change to an approved path returns `409 decision_protected` with the affected paths. Unrelated paths remain editable.
- **Review gates.** `ready_for_review` needs every required field present and every recorded field known, including optional fields that have been entered. `approved` also needs every required field decided, otherwise `422 brief_incomplete`. The opening review needs the six operational workstreams approved. The transition to site operations also needs the opening review and a current operating authorization.
- **Three readiness answers.** `generate` reports complete and decided briefs. `published` and `operate` report facts from the website, authorization and enrollment domains. Approving a brief publishes nothing, releases no curriculum and activates no site.
- **Proposal origin.** The public operation records origin `person`. Only server-side intelligence may record `assistant`, which must name its generator and can never claim `user_confirmed`. Both follow the same human decision.
