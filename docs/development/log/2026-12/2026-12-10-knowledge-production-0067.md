# December 10, 2026 — Migration 0067 knowledge production

## Scope and ownership

WS-KNOWLEDGE-TO-PRODUCT, issue #118. Implements the owner-approved knowledge production tables on top of 0066 (PR #125). Disposable databases only; primary `becomuna_v1` application requires separate owner authorization.

## Meaningful changes

- Logical model and forward migration `0067-knowledge-production`: `knowledge_packages`, `knowledge_package_revisions`, `knowledge_package_revision_sources`, `production_requirement_revisions` and `production_candidates`, with row-level security and no direct application, runtime or public privileges.
- Six restricted organization-scoped commands using the existing command session and organization permission helpers. Unknown and unauthorized records return the same refusal; replays by identifier are idempotent; conflicting replays fail.
- Revisions, sources and requirements are immutable. A candidate changes once, from undecided to accepted for draft or rejected.
- Acceptance locks the pinned rights grants and rechecks findings, coverage and rights. Generated candidates must match the recorded execution receipt and the package's primary source.
- Equivalence verification compares columns, constraints, indexes, triggers and privileges of all seven generation and production tables.

## Verification

Local disposable PostgreSQL 18.7: `db:verify`, `db:apply` (432 tables), `db:scenarios` including `knowledge_production.sql`, fresh `db:migrate` through 0067 plus the synthetic seed, reporting fresh and upgrade acceptance, `db:migration-equivalence` and the generation dispatch integration test passed.

The scenario was checked against deliberate defects: ignoring revocation, ignoring organization permission, and ignoring blocking findings. The first two were detected directly. The third was detected only after also removing the table constraint that independently forbids it. A manual two-session check confirmed that acceptance waits for an uncommitted revocation and then refuses, and that a revocation waits for an uncommitted acceptance; that race is not part of the automated suite.

## Remaining work

- API module, OpenAPI and SDK for these commands; role assignment of the new permissions.
- Native draft import with rights recheck, approval, release and learner readback.
- Production provider admission and primary application remain separately authorized gates.

## References

- Issue #118; PR #123; PR #125; [knowledge production persistence](../../../engineering/KNOWLEDGE-PRODUCTION-PERSISTENCE.md).
