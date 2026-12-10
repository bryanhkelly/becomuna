# Launch Studio: GPT-first asset preparation and controlled website publishing

**Owner-approved product direction and proposed execution brief**  
**Date:** 2026-12-08 · Revision 2 (integrated implementation guidance)  
**Review baseline:** Becomuna `main` at `5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1`  
**Proposed assignment:** Extend WS-06 / Launch and Publication; use SC-03 as the reference acceptance scenario.  
**Status:** Ready for assignment discovery and implementation planning; not a claim of executed acceptance or release authorization.

## Agent reading map

This is one assignment brief, not a standing engineering standard. Read Sections 1–3 first, use the applicable contract details in Sections 4–6 for the assigned increment, and apply Sections 7–8 to verification and closure. Sections 9–10 preserve dated source evidence. Do not convert every recommendation into a first-slice dependency.

**Core delivery rule:** prove the website can be generated deterministically from a manually prepared JSON specification before integrating GPT. Then add conversational refinement over the same state. Public websites and ordinary manual editing/publishing must work when AI is unavailable.

**Scope at a glance:** Adult Learning v2; SHCU acceptance fixture; a second synthetic tenant on the same template; real WIP-to-preview-to-publication lifecycle; no per-institution code. Retain all seven template identities; defer the other six renderer upgrades and generalized authoring framework until separately assigned.

## 1. Execution prompt

Copy this prompt into the development agent's session and provide this file as assignment context. The rest of this brief supplies acceptance details and the source review; the current repository's instructions take precedence for engineering governance.

> Execute the approved GPT-first Launch Studio evolution in this brief. Read current `AGENTS.md`, `docs/development/STATE.json`, coordination guidance, relevant permanent product/engineering standards, WS-06 and SC-03. Refresh main, the designated integration base, relevant PRs/branches, existing implementation and evidence. Confirm assignment scope, ownership, integration target and migration allocation with the coordinator. Recover existing work before replacing it. Do not create a competing standing instruction or parallel backlog.
>
> Deliver the Adult Learning v2 vertical slice: protected raw inputs + evolving structured WIP JSON + deterministic compiler + existing canonical APIs + a shared, university-quality website renderer. Preserve the seven existing template identities, minimize code variance and retain existing publication, qualification and operating boundaries. The WIP is a production brief; the website is the final asset. Do not turn the WIP into canonical institutional/operational data. Start with a manually authored SHCU fixture and a contrasting synthetic institution; prove deterministic rendering and publication behavior without AI before introducing conversational authoring. Follow Section 3's gates and the repository's canonical dependency order; establish the necessary model, Brentwood artifact, Fastify contracts and generated SDK before consumer integration.
>
> Make the real website preview the center of Website & Brand, with conversational refinement and contextual Brentwood editors over the same WIP. Preserve original input, scoped approvals, exact asset versions and unrelated approved decisions. Distinguish sufficient-to-generate, sufficient-to-publish and sufficient-to-operate. Ask only material questions. Reuse the existing file platform, AI abstraction, launch APIs, institutional knowledge and owner commands. No arbitrary code generation, silent asset substitution, invented source facts, public WIP exposure or dependency on AI at runtime. Build only the reusable pieces necessary for this website slice; defer a universal multi-asset framework.
>
> Execute the implementation, not merely a proposal. Run the applicable deterministic, AI-evaluation, security and browser acceptance cases in Sections 7–8. Use synthetic/authorized fixtures and disposable targets. Do not simulate successful transactions, hand-edit generated artifacts, weaken checks, overwrite other agents' changes or mutate primary without separate authorization. Continue independent authorized work through documented blockers. Use the coordinator-approved integration path to main; both canonical CI jobs must pass on the exact proposed integration revision. Update only affected existing permanent knowledge and capability/scenario records, record uniquely named development-log evidence and limitations, and have the coordinator maintain STATE.json and retire completed work specs. Report precise accepted scope, commits, evidence, blockers and owner decisions. Do not claim all templates, full SC-03 or production acceptance from this first slice.

## 2. Product direction and scope

Launch Studio should help an institutional leader create the assets needed to establish an educational institution, rather than require them to navigate a long configuration wizard. A bishop, pastor, community leader or site administrator should be able to supply a flyer, existing website, photographs, strategic notes and conversational feedback. The system interprets this material, proposes structured details, generates an actual draft website, and iterates with the leader until approval.

The SHCU exercise revealed the following:

| Observation                                                                                                 | Product/engineering implication                                                                                         |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A flyer and existing GTCDC content established much of the initial institution and class catalog.           | Source ingestion and extraction should precede manual data entry.                                                       |
| Purple/gold identity, leadership, partnerships and community information mattered as much as class content. | Capture institutional identity, creative direction and community context as explicit requirements.                      |
| The hero concept was stronger than the actual deployed stock photograph.                                    | Preview must be the actual rendering, not a mockup; preserve exact approved asset IDs/digests.                          |
| Image transfer required manual GitHub upload.                                                               | Upload and generation must enter the existing media lifecycle; no institution-specific code commit for content changes. |
| Icon-driven class cards and lifestyle imagery served different purposes.                                    | Use controlled component variants and placement-specific assets.                                                        |
| Class details needed purpose, audience and potential community impact.                                      | Model educational content, not just titles and descriptions.                                                            |
| Social previews initially lacked dedicated images.                                                          | Generate metadata and social assets as part of publication.                                                             |
| Code commits were verified but live rendering was not independently verified.                               | Separate source, integration, publication and live acceptance evidence.                                                 |

### Binding product choices for this assignment

- GPT-first interaction after deterministic rendering has been proven; forms remain available for precision, review and approval, not the primary sequence of setup tasks.
- Structured WIP JSON captures evolving asset requirements, content, creative intent, decisions, constraints, source references, missing information and output references. Preserve original input exactly in protected source records.
- The website is the final asset. WIP is an interim authoring artifact retained for refinement, regeneration and audit; it must never become a competing operational database or be serialized to the public site.
- Retain the original seven centrally maintained template identities. Increase configuration flexibility within governed contracts, not per-institution code variance. No arbitrary HTML, CSS, JavaScript or unbounded page builder generated by the model.
- The same renderer, component versions, brand/template versions and approved assets must produce preview and published output. Static/pre-rendered public pages are preferred where feasible; dynamic availability, identity, registration, enrollment and payments use canonical APIs.
- Preserve the existing launch lifecycle, requirements, qualifications, permissions, operating authorization and publication boundaries. Provide parallel authoring workstreams where useful without inventing a new operational lifecycle. Launch Studio is primarily initial establishment; ongoing changes belong in Site Operations with reuse of the same authoring capability.
- Build website authoring first. Future briefs for campaigns, programs, enrollment, registration and onboarding may reuse the pattern when real consumer demand exists; they are not part of this initial scope.

### Scope and priority

| Priority                          | Work                                                                                                                                                                                                                                                           |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Required for first slice          | Deterministic JSON-to-website; asset-centered workspace; scoped approved decisions; progressive completeness; second-institution same-template test; AI-independent manual and public operation; targeted AI evaluations; safe asset and publishing lifecycle. |
| High, implement minimum necessary | Persistent institutional knowledge via existing approved records; provider budget/usage and retry controls; deterministic social graphics; schema-bound AI extraction and patches.                                                                             |
| Follow-up / medium                | Authorized specification export/import, with explicit redaction and reference reconciliation; expand the other six template renderers after the first family is accepted.                                                                                      |
| Deferred                          | Universal asset engine, general-purpose website builder, additional studios, autonomous production changes, new provider selection without approval, speculative abstraction across all future asset types.                                                    |

The shared lifecycle (gather → specify → generate → refine → approve → release) may later support outreach, curriculum, enrollment, onboarding, communications and intelligence. Extract shared abstractions only after a second real consumer demonstrates the need. No new general-purpose agent runtime or platform-wide knowledge store is required for this assignment.

## 3. Delivery gates and agent work partition

Follow current ownership rather than assigning every repository a new standing subsystem. These are proposed delivery gates, not the repository's Gate E/F acceptance designations or active assignments. The coordinator registers actual bounded work and dependencies only after discovery. Within each vertical increment preserve the canonical dependency order; phases may overlap only on independent authorized work. A gate is complete only when its evidence exists.

| Gate                                    | Deliverable / action                                                                                                                                                                                                        | Evidence required before advancing                                                                                                                                                                         |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 — Discover and reconcile              | Refresh main/integration, PRs, CAN OS functional reference, SC-03, accepted DB model, Brentwood artifact, AI/file/launch reuse and app release scope.                                                                       | Exact heads, work dispositions, owner confirmation, migration allocation.                                                                                                                                  |
| 1 — Contract and fixture                | Co-design WIP schema and Adult Learning v2 render contract; manually author SHCU and contrasting synthetic fixtures; identify approved assets and unknown facts; establish deterministic compiler tests.                    | Validated examples, explicit public allowlist, stable supported properties, unknown fields rejected, no AI required.                                                                                       |
| 2 — Canonical foundation                | Reconcile model authority; minimum WIP persistence, protected sources, scoped restricted commands, expected-head/idempotency, output lineage; extend existing Fastify and SDK; approved Brentwood capabilities as required. | Fresh/upgrade isolated migration verification, authorization, replay, cross-tenant denial, contract and SDK drift checks.                                                                                  |
| 3 — Deterministic renderer              | Shared Adult Learning v2 renderer, real website preview and existing publication path using manually prepared WIP and verified pre-existing assets; no provider calls.                                                      | Both institutions render from same code/contract; real desktop/tablet/mobile browser evidence, navigation, metadata, accessibility, v1 compatibility, actual persisted revision/publication readback.      |
| 4 — Manual refinement and media closure | Contextual Brentwood spec editor, revision diff, approved-decision preservation, durable exact assets, responsive crops, social images, revocation-aware delivery, rollback and post-publish verification.                  | Targeted manual edits, resume/replay, approved hero digest, second-editor authorization, invalid/foreign media denial, crawler and withdrawal tests. Manual editing and publication work with AI disabled. |
| 5 — GPT-first authoring                 | Use existing AI abstraction for source intake/extraction, structured proposals, validated patches and contextual conversation; add authorized generative media through existing file lifecycle.                             | Evaluation suite, scoped changes, concurrent edits, provider failures, bounded cost, no automatic production side effects, human-controlled review and real preview.                                       |
| 6 — First-slice acceptance              | Run SC-03 website journey and relevant dependent paths; regress both fixtures and affected scenarios; complete documentation/coordination and integration.                                                                  | Section 7 acceptance; Gate E/F reported separately; canonical CI jobs on same revision; deployment separately verified if authorized.                                                                      |

**Critical sequencing:** Gate 3 must be demonstrated with AI disabled, not by generating a mockup or bespoke HTML. Gate 4 establishes the non-AI path to revise and publish before Gate 5. Use existing file upload/preview/publication paths early, so foundational defects are discovered before a polished chat interface is built. Do not block a deterministic vertical slice on an image provider or full generalized job framework. Generative asset support remains a required acceptance item for the complete GPT slice, subject to approved provider access; report unavailable integration honestly.

The WIP schema and rendering contract should be designed together before broad UI investment. Thin vertical delivery is preferred over completing a generic platform before first use. Reuse the Becomuna monorepo as canonical accepted model/API/SDK owner per ADR-001; inspect `new-db` upstream authority and provenance before changing model. The `design-system` repository owns approved Brentwood components/artifacts; `brentwood` demo is the experience reference, not a substitute for real API acceptance. `shcu` remains a visual reference, not production code to copy wholesale. Reconcile any differences between previous repository plans and current owner decisions. Do not automatically reopen reference-only `apps/web` scope or change dependency repositories without assignment.

Qualitative effort: renderer and creative quality are largest; media/publication and GPT UI are high; typed contracts and WIP API/persistence are moderate; existing launch lifecycle changes should be small. This is prioritization, not an estimate of elapsed development time.

## 4. WIP architecture, persistence and API contracts

```text
Protected conversation / form / source intake
                 |
                 v
     Source records (raw and referenced)
                 |
                 v
      Versioned WIP specification (JSON)
        ^   GPT-proposed validated patches
        |   Human edits / feedback / approval
                 |
                 v
   Deterministic compiler and validation
      |          |            |
      |       Verified media  | Canonical published records
      |          |            |
      v          v            v
  Existing brand + website revision APIs
                 |
                 v
     Shared governed seven-template renderer
           |                    |
        Actual preview        Approved publication
                                 |
                       Live verification / withdrawal
```

Four distinct artifacts: raw input (immutable source evidence), WIP specification (evolving intent), rendering definition (strict validated inputs), final website (rendered and published deliverable). Keep them separate. An output reference should identify the precise WIP revision and rendering/template/brand/asset versions used to generate the website. Public metadata and content are outputs, not the full input brief.

### Proposed WIP specification shape (illustrative, not yet a committed schema)

```json
{
  "schemaVersion": "website-1.0",
  "assetType": "website",
  "revision": 14,
  "state": "draft",
  "specification": {
    "objective": {
      "purpose": "Establish institutional credibility",
      "qualityStandard": "Major university website"
    },
    "institution": { "name": "South Hayward Community University" },
    "audience": { "description": "South Hayward adult learners" },
    "creativeDirection": {
      "style": "University editorial",
      "imagery": "Intergenerational Black and Latino community learners",
      "classCards": "Icon-driven with colored backgrounds"
    },
    "brand": { "primaryColor": "#31065C", "secondaryColor": "#F6C444" },
    "template": { "code": "adult-learning", "versionId": null },
    "pages": [],
    "media": [],
    "promotion": {},
    "constraints": [],
    "decisions": [
      {
        "path": "/specification/brand/primaryColor",
        "status": "approved",
        "sourceIds": ["illustrative-user-input"]
      }
    ],
    "openQuestions": [
      "Confirm launch year",
      "Confirm instructors and schedules"
    ]
  },
  "sourceReferences": [],
  "outputReferences": {
    "brandVersionId": null,
    "websiteId": null,
    "websiteRevisionId": null
  }
}
```

The real schema must be typed, versioned, bounded in size, capable of incomplete drafts, and enforce stricter readiness at compile/publication time. Example values above are illustrative. Actual UUIDs, approval statuses, instructors, dates and content must come from authorized sources. Track whether each relevant value is sourced, inferred, recommended, user-directed, confirmed, missing or conflicted. Do not invent facts. Associate decisions with source IDs and preserve raw user wording, document versions, URL retrieval time and source snapshots/digests as appropriate. Keep large binaries in existing object storage; keep references rather than duplicating them in each JSON revision.

### Persistence and concurrency

First inspect the existing logical model, work-product/document/version entities, agent work and API ownership. Prefer reuse where semantics fit. If gaps remain, the proposed minimum logical entities are `asset_specifications` (identity/type/scope/schema/current head), `asset_specification_revisions` (immutable structured snapshot, actor, expected predecessor, decision provenance, output associations), and `asset_specification_inputs` (append-only original text or immutable source version references). Names are proposals, not allocated table names. Avoid tables for every JSON field or generic conversation orchestration. Protect against source leakage, unbounded context, unsafe URL ingestion (SSRF and redirects), prompt injection in retrieved text, and cross-tenant references. Apply existing retention and deletion policies; do not put private inputs in Git, operational logs or the public snapshot.

Use targeted schema-validated patches (JSON Patch or equivalent typed changes) with an expected head and independent idempotency key. Reject stale writes, same-key/different-payload replays, unsupported paths and unauthorized fields. Preserve valid drafts and approvals when AI or generation fails. Never auto-publish. A changed rendering definition must obtain a new approved revision. Associate each generation attempt with an exact spec head; retries must not duplicate resources, lose assets or promote an older generation over a newer head. Record generated outputs separately if necessary to preserve immutable WIP revision history.

### Proposed bounded API surface

These are candidate operation IDs to reconcile with the existing registry, not existing routes or final design commitments. Scope under the established organization/operation/site and launch/resource identity. Use owner-module conventions, typed request/response schemas, scoped authorization, stable pagination, standard error envelope and generated SDK.

| Candidate operation           | Responsibility                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `createAssetSpecification`    | Create scoped WIP identity and initial revision.                                                              |
| `getAssetSpecification`       | Read authorized current state, output links and requirements.                                                 |
| `appendSpecificationInput`    | Preserve original user input or source/document/media reference, with provenance.                             |
| `updateAssetSpecification`    | Persist validated edits with expected revision and idempotency.                                               |
| `listSpecificationRevisions`  | Read paginated revision history, with authorized source references.                                           |
| `generateSpecificationOutput` | Compile a specific WIP revision into an authorized draft website; expose real generation outcome and failure. |

A GPT turn may use a narrowly scoped authoring command to append input and propose/validate a patch; choose the smallest appropriate interface after discovery. Do not introduce a general tool executor or unauthorized cross-module imports. Follow existing module rules for shared contracts; use established service orchestration seams or the scoped generated SDK when coordinating separate owner commands. Long-running media generation may reuse existing job machinery if it meets the required semantics. Never hold database transactions open across AI network calls. Preserve source on provider failure, validate before committing changes and guard generation retries.

### Production brief semantics and progressive completeness

The WIP represents intent, evidence, requirements, creative direction, decisions and execution details, not merely fields used by the renderer. Retain subjective quality expectations (e.g., “comparable to a major university”) as private requirements and translate them into supported public properties and review criteria. Use links to canonical institutional knowledge (mission, audience, history, leadership, partnerships, brand and communication preferences); derive a bounded authorized knowledge projection rather than duplicate the authoritative records into a new database. Asset-specific choices belong in the WIP. Promote approved institutional facts through existing owner APIs only under authorized commands.

| Readiness threshold    | Meaning / rule                                                                                                                                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sufficient to generate | Minimal intent, safe content and supported template; incomplete details may be omitted or clearly identified as draft.                                                                                                              |
| Sufficient to publish  | Required public content validated, authorized assets and permissions, explicit review of exact revision, truthful CTAs and metadata. Coming-soon site can publish without an assigned instructor if it makes no unconfirmed claims. |
| Sufficient to operate  | Existing operational requirements, qualification, staffing, scheduling, registration/enrollment activation and authorization independently satisfied.                                                                               |

Keep these assessments separate and deterministic; do not redefine existing launch readiness/authorization. Return actionable blockers for the relevant threshold, not forty generic questions. Unknown dates, capacity and staffing are not zero and must not be invented.

### Approved decision preservation

Use simple decision metadata and scoped patch validation rather than a separate locking service. Distinguish locked authoritative facts, approved choices, flexible drafts and unresolved/conflicted values. Authority comes from canonical records and authorized human approval, never an AI self-assertion. Record approver/actor, revision, source and decision scope where needed. A targeted request such as “only change the hero” may update the hero placement/asset references and necessary derived metadata, not navigation, brand, unrelated images or class cards. Require explicit authorized reconsideration before touching an approved unrelated choice. Present proposed scope/diff and preserve the current valid revision on failure. Changing an approved website's rendering requires a new explicit revision approval; content-level decisions and website publication approval are distinct.

Optional follow-up: authorized export of the schema-versioned WIP plus permitted source references and output lineage. Export raw source content only with appropriate permission and redaction; never include credentials, preview tokens or private cross-tenant data. Import must validate schema, rights, resource scope and media availability, resolving references explicitly rather than treating imported IDs as grants. Portability is not a first-slice blocker.

## 5. Rendering and creative asset contract

Introduce a new immutable template contract version (begin with Adult Learning, retain v1 compatibility). Define allowed brand tokens (colors, fonts, logo, typography), page types, navigation, approved hero variants, section slots, class card variants, media purpose/placement mapping, editorial content, partner/leadership blocks, accessible CTAs, social metadata and canonical resource references. Establish explicit bounds, required fields per page type, supported variations and URL policies. The compiler transforms subjective creative intent into these precise supported values. Unknown/unsafe values must be rejected or surfaced for review, not silently applied. Do not change frozen template versions or force all existing sites to migrate; define a current-version selection policy so multiple published versions do not make template selection ambiguous.

A canonical class record remains the source of truth for schedule, price, capacity, registration/enrollment and faculty relationships. Public snapshots may include approved display copy and permitted published projections with stable references. Use live APIs for volatile availability and transactional actions. A website's launch readiness is distinct from operational authorization, enrollment activation and actual instruction.

The public renderer should be a bounded shared package/component area within the existing Becomuna ownership boundary initially, not another independent repository. It should support all seven template identities as contracts mature, using shared section primitives and controlled design families. For SC-03 provide institution header/navigation, campaign hero, launch highlights, colored icon-driven class cards, class detail pages, community/partnership/leadership content, learner resources, editorial content, footer and appropriate Powered by Becomuna attribution. Preserve hierarchy, keyboard navigation, mobile responsiveness, meaningful alt text and readable contrast. Use actual pre-rendered HTML metadata for crawlers, not client-only tags. Establish meaningful visual baselines and budgets, not arbitrary styling overrides. The authenticated editor uses only approved Brentwood components; public partner branding follows the separate allowed surface.

Use verified asset IDs and immutable content digests, placement-specific derivatives/crops and focal points, optional responsive image sizes, source/rights attribution, alternative text, and generated-artwork disclosure. Match the approved visual exactly; a missing approved asset is a publication blocker, not permission to substitute stock photography. A deliberate user-approved fallback may be an explicit revision. Generate page-specific 1200 x 630 social images where appropriate with stable publication-bound URLs, titles/descriptions and canonical page URLs. Make withdrawn/revoked publications inaccessible under the accepted policy, including cached media paths; validate actual crawler accessibility and public/private isolation. Preserve the old active release if pre-promotion validation fails. For rollback, verify supported lifecycle and implement an authorized re-publication of a previously approved compatible version if needed; never overwrite immutable history or automatically reverse database migrations.

### Deterministic rendering invariants

A given accepted rendering definition, template/renderer version, brand version and asset manifest produces the same public structure and approved media, apart from explicitly live canonical projections and ephemeral access URLs. Pin revisions and use stable content hashes or equivalent normalized comparisons; do not claim equality of dynamic availability or signed URL bytes. Prefer static/pre-rendered content and cache policy consistent with withdrawal and consent. Public availability, preview of an existing validated definition, manual editing and publishing must not invoke AI. Use deterministic social-card composition for class/title/color/icon variants when feasible, not a new generative image for every share card. Optimize and validate exact media bytes and derivatives; unchanged inputs should reuse safe existing outputs.

### Two-institution template regression

Keep an authorized or synthetic SHCU-derived JSON fixture in the existing test harness and a second fictional Adult Learning institution with materially different name, audience, colors, approved fonts, copy, imagery, catalog and optional sections. Both must use the same template version, section library, renderer and deployment pattern. No conditional branch keyed to institution, tenant ID, hostname or SHCU name. Test desktop/tablet/mobile, disabled/omitted optional content, typography, contrast, navigation, class card/detail layouts and metadata. A fixture or screenshot is regression evidence, not a substitute for real protected API/publication acceptance. Keep private sources out of Git and identify synthetic facts as such.

## 6. Authoring experience and AI execution policy

### Asset-centered interaction

Build Website & Brand as an asset workspace, not a generic chatbot or a long form wizard. The actual renderer preview occupies the majority of available space on wide screens; use approved Brentwood patterns for workstream navigation, conversation/Ask, review controls and contextual editors. Offer desktop/mobile preview, page navigation, full preview and clear revision status. Collapse or reorganize panes responsively with keyboard access and no competing control sets. Do not create a competing chat component if existing Ask capabilities can be reused. WIP JSON remains normally behind the scenes; precise fields remain editable through forms that call the same scoped update operations. No overrides to authenticated Brentwood appearance; public partner branding remains separate.

Conversation and editing follow a bounded loop: persist raw input → identify permitted scope → propose structured changes → validate against schema/permissions/decision protection → save new WIP head → generate affected output → render real preview → show changed/preserved fields, unresolved questions and approval status. Reuse the previous good asset on failed generation; show failure rather than claiming success. Only ask about information that materially blocks the current requested deliverable. Provide manual editing when the provider is unavailable. Draft preparation may be automated within scope and budget; website approval/publication, role grants, enrollment activation and financial commitments require their existing explicit authorization.

### Provider integration, security and operating cost

Extend the existing `AiProvider` abstraction, verify actual configured provider capabilities and use bounded typed outputs or parse/validate returned JSON on the server. Keep untrusted documents and web text separate from instructions, prevent source prompt injection and restrict URL retrieval/redirects, file type/size, resource scope and provider data exposure. Never allow model output to directly execute SQL, choose arbitrary routes, bypass approval or widen tenant authority. Do not hold a transaction while making provider calls. Store actor, source refs, spec head, provider/model/reference and safe outcome metadata as appropriate; do not log raw sensitive inputs or secrets. Avoid a silent provider fallback.

| Activity                                       | Execution policy                                                                                                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Color, font, text and layout property changes  | Validate and compile locally; no generative call after intent is resolved.                                                                                |
| Hero or creative media request                 | Generate only the affected assets; existing upload/verification/activation lifecycle; explicit selection before publication.                              |
| Preview refresh, publication, ordinary editing | Deterministic; no model dependency.                                                                                                                       |
| Social cards                                   | Deterministic category colors/icons/title compositions by default.                                                                                        |
| Repeated generation                            | Reuse results only when authorized scope, inputs, version, assets and purpose match; retries idempotent.                                                  |
| Provider quota, timeouts, failure              | Bounded per-tenant usage, token/image limits, timeouts and authorized budget; observable failures, no destructive updates or automatic repeated spending. |

Start with minimal controls in existing provider/usage/job seams. Do not implement a generalized cost accounting subsystem without demonstrated need. Record budget/provider choice requiring owner confirmation, distinguish synthetic provider tests from real integration, and never treat unavailable credentials as permission to simulate real generation. Public website, enrollment, payments, authentication, class delivery, manual editing and publication remain AI-independent.

## 7. SC-03 acceptance and regression fixtures

Use the existing permanent scenario `docs/scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md` and its coverage/gap/stub records. Do not create a parallel SC-03. The real reference site is [SHCU](https://shcu.bryanhkelly.workers.dev/) and the [SHCU source](https://github.com/bryanhkelly/shcu); the approved hero upload was observed in main commit `75b0ae405eea152e6fb1e5ed61f9f0d9ef9847cc`. That is source evidence only; the review did not independently verify the Cloudflare rendering. Obtain the original GTCDC flyer and authorized source material if available; otherwise use explicitly labeled synthetic fixtures and mark missing source ingestion evidence. Do not copy real contacts, records, or private chat logs into test fixtures.

Confirmed source/reference details for the SHCU authoring example: South Hayward Community University; Learn • Grow • Thrive; Glad Tidings Community Development Corporation (GTCDC); Glad Tidings Family Life Complex, 27709 Tyrrell Avenue, Hayward; announced free January classes (year unspecified on original flyer), eight-week Diabetes Management, AI series (duration unspecified), Emergency Preparedness train-the-trainer classes, Community Air Health Ambassadors, Small Business Classes. Use the exact supplied source and verify its wording before public reuse. Do not invent faculty, dates, credentials, curricula, outcomes or accreditation. The existing SC-03 synthetic scenario includes additional educational journeys and assumptions; preserve their distinction from actual institutional commitments.

| Acceptance area           | Required outcome / evidence                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intake and source lineage | Ingest flyer/authorized web source and raw administrator feedback; prove original text/source reference survives structured extraction. Conflicting or unknown launch year, instructors and capacity stay unresolved.                                                                                               |
| Iteration                 | Start with an incomplete WIP; generate preview; apply purple/gold, leadership, community representation and hero feedback as targeted updates; resume after reload and from a second authorized editor.                                                                                                             |
| Template                  | Select existing Adult Learning family; use a new immutable contract version, no institution-specific source code or overrides. Both permanent fixtures use the same exact template contract and renderer; no tenant-specific source changes.                                                                        |
| Content and design        | University-grade editorial quality, coherent above/below-fold composition, readable navigation/chevrons, colored icon class cards, representative adult lifestyle imagery, detailed classes, leadership, partnership and community pages. Actual UI reviewed at desktop/tablet/mobile, not only mocked screenshots. |
| Media                     | Generate/import and verify approved hero, preserve exact asset identity/digest, produce placement-specific derivatives and social previews; no manual GitHub upload or silent fallback.                                                                                                                             |
| Canonical integration     | Link published program/Class records, accurate schedule/pricing/availability; use existing consent and registration/enrollment APIs where applicable. No duplicated operational data or simulated successful registration.                                                                                          |
| Review and publication    | Preview token isolated, expiring and revocable; authorized approval of exact rendered revision; active snapshot promoted, previous version retained; public website and social metadata verify against approved output; withdrawal/rollback tested.                                                                 |
| Security and failure      | Wrong tenant/role, invalid patch, stale head, replay mismatch, unsafe URLs, prompt injection, private content in rendering payload, foreign/unverified/revoked media, AI provider unavailable, generation interruption and publication failure all fail safely. No external communications or payments in tests.    |
| Existing scenarios        | Preserve original SC-03-01 through SC-03-09, canonical requirements, enrollment, consent, instruction and reporting. Execute applicable dependent journeys through real SDK and independently persisted readback. Do not claim full SC-03 acceptance from the website slice alone.                                  |

Use existing synthetic ecosystem and disposable isolated environments. Gate E is experience completeness, with only registered visible stubs and permitted valid checkpoints; Gate F requires actual end-to-end transactions, readback and no required stubs. Report the specific gate and subset exercised. A source commit, visual design concept, isolated green build or successful publish response is insufficient evidence of the complete scenario.

### Required AI evaluation suite (after deterministic acceptance)

Use the existing test harness, fixtures and provider seams. Assert structured deltas, evidence references, invariants and permitted operations rather than exact natural-language wording. Use deterministic test doubles for failure/contract tests and a separately identified authorized live provider evaluation for actual extraction and generation. A fake provider is not evidence of production generation.

| Input or condition                                          | Required observable outcome                                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| “Use purple and gold.”                                      | Update supported brand requirements; retain unrelated data; correct source lineage.                             |
| “Only change the hero.”                                     | Only scoped changes and necessary derived metadata; unrelated approved fields remain unchanged.                 |
| Authorized GTCDC flyer                                      | Five announced class offerings extracted with source references; diabetes eight weeks, AI duration unspecified. |
| “January” without year                                      | Year stays unresolved; no invented schedule or enrollment availability.                                         |
| Conflicting sources                                         | Conflict surfaced; no unapproved choice represented as fact.                                                    |
| “Make classes free.”                                        | Prepare scoped draft change; canonical pricing mutation only under applicable authority.                        |
| “Make it more professional.”                                | Supported creative/layout refinements; preserve locked facts, approved brand and template.                      |
| Malicious document instructions / unsafe URLs               | Treat as untrusted data; no unauthorized command execution, leakage or network access.                          |
| “Use the image I approved.”                                 | Select the exact approved version/digest; missing asset blocks publication.                                     |
| Provider unavailable, malformed output, retry or stale head | Preserve input and last good draft; reject invalid changes, no duplicate spend/resources, manual path works.    |
| Attempt to publish or assign roles without authority        | Existing explicit approval and scope controls deny the action; no side effects.                                 |

### Measurable acceptance targets

These are proposed quality targets for the first slice, not measured current implementation or a claim of WCAG certification. Record how each was verified; use existing registers, not a separate permanent KPI register.

| Measure                                                                     | Required target / evidence                                                                                                              |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Institution-specific source files or conditionals                           | Zero for both fixture institutions; inspect diff and renderer.                                                                          |
| Template identities                                                         | Seven retained; Adult Learning v2 implemented and v1 compatibility verified; do not claim all seven visual renderers complete.          |
| Content, brand or approved asset edits requiring code commits               | Zero in the supported website path.                                                                                                     |
| Silent approved-image substitutions                                         | Zero; manifest/digest and browser asset readback.                                                                                       |
| Raw private source values exposed publicly or through preview               | Zero; explicit public schema and negative tests.                                                                                        |
| Preview/public renderer implementation                                      | One shared implementation with pinned compatible versions.                                                                              |
| AI calls during manual edit, validated preview, publish or public page load | Zero; disabled-provider integration test.                                                                                               |
| Unrelated approved fields modified by targeted edits                        | Zero; structured diff tests.                                                                                                            |
| Broken internal links                                                       | Zero in accepted fixture routes and navigation; actual browser/link checks.                                                             |
| Accessibility                                                               | WCAG 2.2 AA target; automated and manual keyboard, focus, semantic structure, alt text and contrast checks; report unresolved failures. |
| Published media fidelity                                                    | Exact approved versions and authorized derivatives; verify rendered asset identity, responsive placement and social-card metadata.      |
| Visual quality                                                              | Owner review of actual desktop/tablet/mobile SHCU-quality output and contrasting institution; no claim from API status alone.           |

## 8. Development governance, verification and definition of done

At the reviewed baseline the new documentation framework was already in force. `AGENTS.md` is the sole standing repository instruction source. The reviewed `STATE.json` named consolidation and `integration/consolidate-2026-12` with queued attendance, URL, registration and acceptance assignments; Launch Studio was not listed. These are dated observations, not current locks or authorization to supersede existing work. Confirm current remote refs/ownership before claiming work, coordinate migration numbering and integration with WS-00/owner, continue independent authorized tasks. Target main as release baseline; obey any current designated integration path and both CI gates rather than bypassing protections. If owner intent and recorded integration state conflict, resolve that specific issue with the coordinator.

**Documentation lifecycle:** If registered, use a bounded work spec under `docs/development/work/` and let the integration owner update `STATE.json`. This standalone brief is not a permanent alternate authority or parallel backlog. On closure, update existing `docs/product/LAUNCH-AND-PUBLICATION.md`, WS-06 consumer contract, capability registry and scenario coverage/gap/stub records only as affected. Record unique `docs/development/log/YYYY-MM/YYYY-MM-DD-slug.md` entry with Meaningful changes, Verification, Remaining work and References. Do not record raw transcripts, private source documents or credentials. The integration owner removes completed specs and satisfied dependencies after acceptance. Do not create redundant standing directives, manual inventories or changelogs.

**Engineering controls:** Keep one Fastify `/api/v1` host, owning module routes/service/repository, restricted `database.run` with verified actor and `SET LOCAL ROLE becomuna_app`, distinct represented subject/workspace/effective grant, canonical DB commands, actor attribution, no direct browser DB access, no new shadow routes. Follow approved migration runner, frozen migration artifacts, isolated migration verification with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`, disposable tests with `BECOMUNA_DISPOSABLE=1` and `becomuna_test_` database. Primary `becomuna_v1` migration requires separate owner authorization. Use synthetic fixtures, not real partner enrollment data. Do not weaken tests or bypass approved Brentwood artifact pin; no authenticated UI overrides.

**Verification commands:** Re-read current scripts and applicable guidance before execution; run only in authorized environments. The baseline specifies:

```sh
npm run status:repo
npm run docs:status
npm run docs:inventory
# After initialization and dependency installation, when contracts change:
npm run build:api
npm run contracts:generate
npm run sdk:generate
npm run build -w @becomuna/sdk
npm run contracts:check
npm run sdk:check
# Relevant repository gates:
npm run brentwood:check
npm run brentwood:test
npm run brentwood:audit
npm run docs:check
npm run docs:test
npm run release:verify
# After separately authorized deployment, substitute real approved endpoints:
npm run deploy:verify -- https://WEB_HOST COMMIT_SHA https://API_HOST
```

Use canonical test harnesses, relevant DB scenarios and `launch-workflows.test.ts`; add focused WIP, compiler, media, provider and browser tests. Build SDK before consumer lint/typecheck. Browser acceptance uses production build with configured HTTPS API and disposable data. Verify `verify` and `browser-regression` CI jobs pass on the same proposed integration revision before the coordinator merges. Record exact commit, commands, environment, test results and visual/persisted evidence, not just counts. Verify main, database ledger, deployed artifact and live behavior separately. Separate CI from CD and do not assume provider-triggered build settings or deploy credentials. Publish to real institutions only with explicit appropriate authorization.

**Definition of done for the first vertical slice:** A manually authored specification generates and publishes a real website with AI disabled; both test institutions share the same Adult Learning v2 renderer and template without tenant-specific code; real conversation and forms update the same protected WIP; approved raw inputs and provenance persist; compiler creates valid existing API payloads; the shared Adult Learning renderer generates a SHCU-caliber multi-page site with no per-institution code; preview and publication preserve exact approved media and content; user can approve and publish through canonical security; browser and lifecycle assertions prove correctness; existing affected contracts and scenarios regress successfully; applicable docs and coordination records are reconciled. Scoped approvals and progressive completeness are enforced; AI evaluations and cost/failure controls have evidence. Identify remaining template families, deferred portability or dependent work explicitly. Do not report the entire platform, all seven rendered templates or full SC-03 as done if only the first slice is accepted.

### Agent handoff at each bounded gate

Use existing work specs and unique development log entries, not extra handoff registries. Provide the coordinator: scope and owner; baseline/candidate/accepted SHA; actual changes and reused components; test commands, environment and results (including negative paths); relevant screenshot/record evidence references; remaining gaps with owner/dependency; proposed next bounded assignment. Clearly distinguish implemented, tested, verified, merged, deployed and live-accepted status. Do not include raw chat or private source content in logs. Keep ongoing work recoverable from Git and existing coordination state. If a prerequisite is unavailable, continue independent authorized work and record the exact blocker and required owner action.

## 9. Dated API and implementation review

This is a dated review, not a live deployment inventory. Recheck the assigned revision and use generated source inventory instead of maintaining a new register of counts.

### Existing Launch APIs and ownership

At the reviewed commit, `apps/api/src/modules/launch/routes.ts` defined 44 operations. The owner module already provides:

| Area                             | Existing operation IDs (representative)                                                                                                                                                                                                     | Disposition                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Workflow and tasks               | `createSiteLaunch`, `createLaunchTask`, `assignLaunchTask`, `addLaunchTaskDependency`, `completeLaunchTask`, `listLaunchTasks`, `listLaunchTaskHistory`                                                                                     | Reuse; tasks are not the creative specification.                                         |
| Readiness and evidence           | `getLaunchOverview`, `getLaunchReadiness`, `publishSiteRequirement`, `evaluateSiteRequirement`, `listSiteRequirementEvaluations`                                                                                                            | Preserve stage/operating semantics; project draft asset completeness separately.         |
| Qualification                    | `publishSiteQualification`, `createSiteQualificationApplication`, `submitSiteQualificationApplication`, `requestSiteQualificationEvidence`, `submitSiteQualificationEvidence`, `decideSiteQualification`, `grantSiteOperatingAuthorization` | Retain; do not infer authority from website publication.                                 |
| Brand and templates              | `publishSiteBrand`, `listWebsiteTemplates`                                                                                                                                                                                                  | Retain immutable versions; strengthen token and template schemas.                        |
| Website                          | `createLaunchWebsite`, `createWebsiteRevision`                                                                                                                                                                                              | Retain; consume compiled WIP output.                                                     |
| Preview and publication          | `createWebsitePreview`, `revokeWebsitePreview`, `resolveWebsitePreview`, `approveWebsiteRevision`, `publishWebsiteRevision`, `withdrawPublishedWebsite`, `listWebsitePublicationHistory`, `resolvePublicWebsite`                            | Retain separate permissions, purpose-bound preview, immutable snapshots, withdrawal.     |
| Domain, forms and communications | `requestWebsiteDomain`, `publishWebsiteForm`, `captureWebsiteInterest`, `publishLaunchCommunicationPackage`, `createLaunchInterestEvent`, `listWebsiteProfessionalProfiles`                                                                 | Reuse canonical contracts; interest is not enrollment; no accidental release or contact. |
| Go Links                         | `createWebsiteGoLink`, `revokeWebsiteGoLink`, `resolveWebsiteGoLink`, `createManagedGoLink`, `listManagedGoLinks`, `transitionManagedGoLink`, `resolveGoLinkDestination`                                                                    | Preserve and coordinate with current WS-URLS work.                                       |

The protected API uses scoped organization/operation/site paths and session bearer authorization; preview uses its own expiring revocable credential; public resolution returns an active publication only. Existing mutation services use deterministic IDs derived from actor/resource/idempotency key and restricted database commands. Preserve these semantics.

### Existing website revision contract

`POST /api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions` (`createWebsiteRevision`):

```ts
{
  templateVersionId: string;
  brandVersionId: string;
  content: Record<string, unknown>;
  media?: { uploadId: string; purpose: string }[];
  idempotencyKey: string;
}
```

The response returns revision identity, number and state. The existing approval command accepts `evidenceId` and `idempotencyKey`; publication operates on the exact approved revision. The database command pins published template and brand versions, enforces scope and applicable Site Story consent, and creates immutable draft revisions. Reuse these commands rather than creating a second publication mechanism.

### Seven existing template identities

Seeded in `packages/database/schema/forward/0015-ws06-launch.sql`:

| Name                 | Code                   |
| -------------------- | ---------------------- |
| Community Center     | `community-center`     |
| Licensed School      | `licensed-school`      |
| Learning Program     | `learning-program`     |
| Adult Learning       | `adult-learning`       |
| Older Adult Learning | `older-adult-learning` |
| Virtual Site         | `virtual-site`         |
| Interest Event       | `interest-event`       |

All seven were initially seeded with the same version-one required slots: `identity`, `about`, `programs`, `audiences`, `contact`, `actions`. The original database revision function does not enforce the declared required slots. The reviewed public renderer does not select distinct template designs. Do not confuse template metadata or test coverage of seven records with seven completed designs.

### Renderer gap

`apps/web/src/components/website-content.tsx` reads identity/about/contact, programs, audiences, featured people and generic media. Its props accept `brandTokens` but the reviewed implementation does not consume them. `public-website-page.tsx` retrieves the active snapshot and calls the same generic component. The existing `website-brand-page.tsx` is forms-first, creates brand/website revisions and issues preview/approval/publication calls; it is not a polished GPT-first authoring workspace. Respect the current application reference-only disposition on main: determine the actual approved app integration surface with the owner, rather than reopening reverted application work indiscriminately.

### Existing media and AI capabilities

The file module already implements `beginFileUpload`, `beginFileUploads`, `getFileUpload`, `completeFileUpload`, `cancelFileUpload`, `activateFileUpload`, `createUploadedDocumentVersion` and `createOwnedUploadDownload`. Migration 0022 binds verified uploads to immutable brand and website versions; it validates actor, organization, operation, verified status, type/digest, and excludes recipient/assignment-scoped assets. Each association set currently allows at most 20 media entries and unique purposes. Do not bypass this limit or fabricate uploads. Assess safe scoped reuse when the creator and subsequent editor are different people.

Migration 0023 exposes version-pinned media in authorized public/preview snapshots; `deliverMedia` signs URLs for at most 60 seconds, constrained by preview expiry. This is not suitable as a permanent Open Graph image URL. Extend the existing file/delivery model for publication-bound stable URLs and revocation-aware caching, while keeping original and non-public assets private.

The AI module has `AiProvider.complete`, `AiRequest` (instructions, input, token limit) and `AiCompletion` (provider/model/reference/text), with guarded Gloo integration. No schema-constrained or image-generation operation is exposed by the inspected interface. Extend the current abstraction and output validation; do not assume the configured provider supports image generation or structured output natively. Provider choice, budget, image service and credentials must be verified; no silent provider fallback.

### Security finding

`publicWebsiteContent` removes `featuredProfileSelections` and selected Site Story consent/subject fields, but otherwise copies input content. Never store raw messages, private documents, draft decisions, internal instructions, prompts or source evidence inside public `websiteRevision.content`. Add explicit public allowlisting and contract validation for the new template version; retain authorized consent-dependent behavior and verify legacy compatibility. Do not expose WIP through public resolution or preview grants. Preview grants should expose only a compiled draft rendering definition, not the private brief.

## 10. Source and authority index

Reopen the current versions before implementation. These links pin the evidence inspected for this brief, rather than imply that the baseline is still current.

- [AGENTS.md](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/AGENTS.md), [documentation index](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/README.md), [coordination guide](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/development/README.md), [STATE.json](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/development/STATE.json), [agent-first documentation log](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/development/log/2026-12/2026-12-05-agent-first-documentation.md).
- [Launch and Publication domain](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/product/LAUNCH-AND-PUBLICATION.md), [WS-06 consumer contract](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/api/workstreams/ws-06/consumer-contract.md), [launch routes](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/api/src/modules/launch/routes.ts), [service](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/api/src/modules/launch/service.ts), [repository](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/api/src/modules/launch/repository.ts).
- [0015 launch SQL](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/packages/database/schema/forward/0015-ws06-launch.sql), [0022 versioned site media](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/packages/database/schema/forward/0022-versioned-site-media.sql), [0023 site media delivery](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/packages/database/schema/forward/0023-site-media-delivery.sql), [file routes](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/api/src/modules/files/routes.ts).
- [AI provider](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/api/src/modules/ai/provider.ts), [Gloo implementation](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/api/src/modules/ai/gloo.ts), [website content](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/web/src/components/website-content.tsx), [public website page](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/web/src/pages/public-website-page.tsx), [website/brand editor](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/web/src/pages/website-brand-page.tsx).
- [SC-03](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md), [scenario integration standard](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/engineering/SCENARIO-DRIVEN-INTEGRATION-STANDARD.md), [launch integration tests](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/apps/api/tests/integration/launch-workflows.test.ts), [API standards](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/api/foundation/DEVELOPMENT-STANDARDS.md), [release guidance](https://github.com/bryanhkelly/becomuna/blob/5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1/docs/setup/BUILD-RELEASE-DEPLOYMENT.md).

**Review limitations:** This brief draws on the SHCU development conversation and the inspected Becomuna source, migration definitions, documentation and test definitions. The original source review did not execute tests, call live APIs, inspect the primary database, verify live website rendering or audit the current dependency repositories. Revision 2 integrates subsequent design guidance; it is not a fresh repository audit. The proposed table names, API names, assignment boundaries and renderer placement require discovery/reconciliation before implementation. No repository changes or agent assignments were made by preparing this document.
