# Knowledge production persistence

Status: owner-approved on December 10, 2026 (issue #118 coordination). Approval covers the reuse mapping, the five tables, the four permissions and `curriculum_imports` as the draft-time manifest of record. Planned identifiers: `0066` integrates the generation budget and execution candidate; `0067` adds the knowledge production tables. Identifiers are recorded only when their migrations land in the manifest, after disposable acceptance. Primary application still needs separate owner authorization.

Baseline: main `105cb6b4` (logical model 425 tables, migrations through 0065) plus the then-unnumbered generation budget and execution candidate, since integrated as forward migration `0066-generation-execution-accounting` (`generation_budgets`, `generation_executions`).

## Principles

- Reuse native assets, rights grants, documents, curriculum, item banks, content manifests, `provider_connections`, `domain_events` and the generation budget/execution candidate. No parallel LMS, Files registry, source registry, queue or graph store.
- Persist immutable revisions by semantic digest. Large canonical JSON (document extraction, coverage, knowledge package, specifications, evaluation findings) is stored as a content-addressed managed asset; rows hold digests, lineage keys, state and the minimum indexed facts. Per-page, per-block or per-question tables are not proposed.
- Every new table is organization-scoped, protected by the common restricted transaction and RLS, and written only through restricted commands.

## Existing contracts reused

| Lineage need                                               | Existing table                                                                                                                 | Fit                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source bytes, digest, ownership                            | `assets`                                                                                                                       | Direct. Canonical extraction, coverage, package and specification JSON are also assets (`mime_type` `application/json`, `digest` = SHA-256 of canonical bytes).                                                                                                |
| Source rights and purpose                                  | `asset_rights_grants` (`purpose`, validity, `evidence_id`, revocation)                                                         | Direct for local production and release. External generation destinations need either a purpose vocabulary entry per destination or a `provider_connections` reference; propose the purpose `external_generation` plus the existing execution `connection_id`. |
| Immutable source document identity                         | `documents`, `document_versions`                                                                                               | Optional. Use when the source is a managed document; a raw asset is sufficient otherwise.                                                                                                                                                                      |
| Provider configuration, execution, reservation, settlement | `provider_connections`, `generation_budgets`, `generation_executions`                                                          | Direct. Executions already pin `source_asset_id`, `source_digest`, `rights_grant_id`, `request_digest` and `artifact_digest`.                                                                                                                                  |
| Native draft lesson content                                | `course_versions`, `course_units`, `lessons`, `activities` (`configuration`)                                                   | Direct for the private draft course version; release uses existing `release` verb and approval.                                                                                                                                                                |
| Native assessment                                          | `item_banks`, `assessment_items`, `item_versions` (`prompt`), `assessments`, `assessment_versions`, `assessment_version_items` | Direct. `instruction-spec/v1` assessment items map to single-choice `item_versions.prompt`; `rationale` and source block lineage stay in the prompt payload.                                                                                                   |
| Import provenance and native mapping                       | `curriculum_imports` (`source_asset_id`, `format`, `digest`, `state`, `report`), `curriculum_external_refs`                    | Direct. A knowledge production import uses `format` `knowledge-package/v1`; `curriculum_external_refs.external_key` records the instruction item identifier for each created lesson, activity or item.                                                         |
| Released content and rights pins                           | `content_manifests`, `content_manifest_items`                                                                                  | Direct at release only (requires a course version).                                                                                                                                                                                                            |
| Audit and outbox                                           | `domain_events`                                                                                                                | Direct.                                                                                                                                                                                                                                                        |

## Gaps that need new logical tables (five)

1. `knowledge_packages`: organization-scoped reusable identity (`organization_id`, `key`, `title`, `created_by`).
2. `knowledge_package_revisions`: immutable revision (`package_id`, `revision`, `digest`, `manifest_asset_id`, `knowledge_profile`, `document_extraction_digest`, `document_coverage_digest`, `engine`, `engine_profile`, `engine_version`, `coverage_complete`, `created_by`). Append-only; no update verb.
3. `knowledge_package_revision_sources`: immutable source collection (`revision_id`, `asset_id`, `source_digest`, `role` `primary|supporting`, `rights_grant_id`, `position`). Enforces one primary source and pinned rights per source.
4. `production_requirement_revisions`: typed requirement pins (`package_revision_id`, `instruction_digest`, `kind` `speech|study_guide|assessment`, `schema`, `digest`, `spec_asset_id`, `quality_policy`). Independent of executable generation specifications and provider configuration.
5. `production_candidates`: generated or authored candidate with evaluation and repair lineage (`requirement_revision_id`, `execution_id` nullable for local or authored work, `artifact_asset_id`, `artifact_digest`, `evaluation_digest`, `findings_asset_id`, `measured` jsonb of actual outputs, `blocking` boolean, `repair_of_id`, `state` `candidate|rejected|accepted_for_draft`). Dependency closure: a candidate accepted for draft requires its requirement revision, package revision and every source rights grant to remain valid at acceptance.

The private coordinated asset manifest is the `curriculum_imports.report` of the import that turns accepted candidates into the native draft, plus its `curriculum_external_refs`; no separate manifest table is proposed until release, where `content_manifests` applies.

## Compatibility findings

- Locators: `knowledge/v1` locators are text offsets (`path`, `start`, `end`) over the projected text. `document-extraction/v1` already records page index and block offsets, so page locators are derivable for PDFs. Slide, table cell, time range and track locators require a `knowledge/v2` discriminated locator (`text|page|slide|table_cell|time_range|track`) carried inside the package JSON; no column changes are needed because locators are not indexed.
- `asset_derivatives` is image-specific (`maximum_dimension`, `width`, `height`) and is not used for extraction or coverage artifacts; those are independent assets referenced from the package revision.
- Timelines, edit decision lists and checkpoint references (Section 16 roadmap) fit as further versioned JSON assets referenced from `production_candidates`; no allocation is proposed for them now.
- Intake Section 18 (manual, AI-assisted and mixed authoring; timed checkpoints): manual and generated questions use the same native `item_versions`; field-level provenance and locks travel in candidate and import payloads. The versioned checkpoint placement association activates with media and checkpoint work (II-01 to II-07) and is not among the five tables.
- `generation_executions` pins one `source_asset_id`. Multi-source packages execute against the primary source asset and pin the full collection through `request_digest` (which covers the package revision digest); the candidate row links execution and package revision.

## Permissions and acceptance

Propose `author_knowledge_package`, `read_knowledge_package`, `evaluate_production_candidate` and `import_production_draft` (existing `verb_noun` convention), plus the already proposed `execute_generation_provider`, all organization-scoped and checked in restricted commands. Disposable acceptance must prove tenant isolation, denied writes under `becomuna_app` without grants, immutability of revisions, revoked-rights blocking at candidate acceptance and import, and replay-safe import idempotency.

## Implemented by 0067

`0067-knowledge-production` creates the five tables with restricted commands `create_knowledge_package`, `record_knowledge_package_revision`, `record_production_requirement`, `record_production_candidate`, `decide_production_candidate` and `read_knowledge_package_revision`. Differences from the proposal:

- Source rights must be `instruction` grants: `asset_rights_grants.purpose` allows only `instruction`, `website`, `marketing` and `distribution`. An external generation purpose is not added, so these commands cannot authorize external transmission.
- `import_production_draft` and its permission are deferred to the migration that implements the native import command.
- Permission codes are registered but granted to no role.
- `accepted_for_draft` requires non-blocking findings, complete coverage and currently valid rights for every pinned source. It is neither approval nor release. Revoking rights afterward does not rewrite the decision, so import must check rights again.

## Decisions

1. Five tables and reuse mapping: approved.
2. Identifiers: `0066-generation-execution-accounting` integrates the generation budget and execution candidate; `0067` adds the knowledge production tables.
3. `curriculum_imports` is the draft-time manifest of record: approved.
