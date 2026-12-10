# December 10, 2026 — Knowledge production persistence proposal

## Scope

Independent WS-KNOWLEDGE-TO-PRODUCT coordination work for issue #118 while migration allocation is pending. Documentation only: no logical-model edit, migration or database change. Owner approved the proposal the same day; identifiers are recorded when their migrations land.

## Meaningful changes

- Added the [knowledge production persistence proposal](../../../engineering/KNOWLEDGE-PRODUCTION-PERSISTENCE.md), reconciling Knowledge Package, document extraction and coverage, production requirements, candidate evaluation and repair, and native draft import with existing `assets`, `asset_rights_grants`, `document_versions`, curriculum, item bank, `curriculum_imports`, `content_manifests`, `provider_connections`, `domain_events` and the unnumbered generation budget/execution candidate.
- Identified five proposed tables, four proposed permissions in the existing `verb_noun` convention, and the `knowledge/v1` text-offset locator gap for slide, table, time and track sources.

## Verification

Inspected main `105cb6b4` `packages/database/model/logical-model.json` (425 tables), migrations through 0065 and `schema/candidates/knowledge-generation-execution.sql`. `npm run docs:check` passed.

## Remaining work

A proposal is not allocation, acceptance or authorization. WS-00 allocation, disposable acceptance and separate primary authorization remain required. Implementation of the approved tables, restricted commands and import follows allocation.

## References

- Issue #118; PR #113 Sections 15–17; PR #121.
