# Curriculum Studio: external curriculum planning and ingestion

Status: owner-directed product requirements, December 15, 2026. This describes the target, not production acceptance. Existing native course authoring remains supported.

## Purpose

External planning is a first-class workflow. Publishers may design curricula in their own tools and upload the plan independently of instructional content. Native planning is optional; no AI provider or external authoring tool is required. Becomuna validates, reconciles, manages, licenses and delivers the imported curriculum through its native records.

A curriculum package may be plan-only, partially populated or complete. All planned courses, units, lessons, session plans and asset requirements must be visible to authorized authors in a private workspace. Planned items are not available learner content and must not count as completed production or approved publication.

## Actors

Curriculum publishers, authors, independent reviewers, site operators, instructors and enrolled learners. External tooling is optional and cannot confer native authority.

## Capabilities

Plan import, preview, private scaffolding, incremental fulfillment, revision, export, delivery readiness, independent approval and native adoption.

## Lifecycle

- Use versioned portable JSON; human-authored YAML/Markdown may compile to it outside the platform. Separate curriculum plan, content batches and source evidence. Stable publisher-scoped keys identify records; native UUIDs are resolved server-side, never trusted from unvalidated input.
- Validate without mutation; preview additions, changes, conflicts, missing files, dependencies and rights. Scaffold draft native records and persist import mapping. Fulfill existing requirements incrementally with verified content. Revise by expected revision with history and conflict reporting; export a portable plan and manifest later.
- Import retries and same-key/same-digest replays do not duplicate records. Conflicting revisions fail closed. Preserve native author edits, teacher supplements, prior releases, class adoptions and learner records. Explicit review is required for reconciliation.
- Require rights for every source and asset, exact approved asset revisions, independent editorial review and separate publication. External processing requires separately authorized rights. No invented file URLs, direct browser/database writes, automatic publication or implied professional credential.

## Business rules

A portfolio can compose multiple courses from shared knowledge and approved instructional material. Reconcile the existing course-version/unit/lesson/activity model and blueprint/track relationships before introducing any new persistent identity. Shared content may be referenced by different native course versions; released versions are immutable. Changes propagate through explicit new revisions, not silent updates.

Use the five existing Class delivery modes: onsite, online_live, self_paced, blended, facilitated. Seminars, workshops and practicums are instructional patterns, not new delivery enums. A delivery plan specifies preparation, live instruction, activities, assessments and follow-up; self-paced has no live occurrences. Required assets vary by delivery plan. Optional missing media does not block a ready delivery; required missing or unapproved content does. Microlearning discovery is a separately reconciled capability.

## Studio experiences

Provide import preview and results; portfolio and course composition; module/lesson editor; asset inventory with planned specifications and fulfillment status; source/rights/approval evidence; conflict resolution; delivery-specific readiness; and explicit release/adoption. Distinguish source availability, draft, accepted candidate, approved and published. Use Brentwood only and canonical SDK reads/mutations. Learners must never see missing media as playable or be enrolled in unavailable delivery.

## Dependencies

Programs owns native authoring/import, content intelligence owns extraction and knowledge packages, Knowledge-to-Product owns production/evaluation, AI execution owns routing and accounting, Files owns bytes, commerce owns rights/distribution, and learning/instruction owns delivery. Reuse curriculum_imports, curriculum_external_refs, content_manifests, assets, rights grants and production requirements/candidates; coordinate schema changes before allocation. Complete the existing native lesson import bridge jointly rather than duplicate it.

## Authorization

Use the existing scoped identity, content rights and release authorities. Import is not approval; review is not publication. Preview is private and cannot resolve unauthorized native assets.

## Implementation

Initial pure validation lives in `apps/api/src/modules/programs/curriculum-plan.ts`. No route or durable import is active by virtue of this specification.

## Acceptance

Follow the [ingestion execution brief](../development/intake/curriculum-ingestion/README.md) and existing scenario register. Require actual persisted readback, tenant isolation, replay, immutable release and native learner outcomes before acceptance.

## Limitations

Portable plan validation is the first slice only. Persistent mapping, content fulfillment, shared composition and delivery readiness require canonical contract reconciliation. No primary migration or publishing is authorized by this document.

See [learning and instruction](LEARNING-AND-INSTRUCTION.md), [knowledge production persistence](../engineering/KNOWLEDGE-PRODUCTION-PERSISTENCE.md), and [application implementation](../application/APP-02-IMPLEMENTATION.md).
