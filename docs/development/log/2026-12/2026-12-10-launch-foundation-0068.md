# December 10, 2026 — Launch workspace foundation and migration 0068

## Scope and ownership

WS-LAUNCH-FOUNDATION, dispatched by the owner after PR #124 was accepted. Migration `0068-launch-foundation` was reserved in issue #118. Disposable databases only; application to primary `becomuna_v1` requires separate owner authorization.

## Meaningful changes

- Six private tables for workstreams, inputs, proposals, brief revisions, decisions and output links, with row-level security and no direct application, runtime or public privileges. They extend the existing `launch_workflows` identity, scope authority and audit events.
- Sixteen restricted commands and scoped reads. Internal helpers are not callable by the application. Audit events record paths and digests, never private text.
- Nineteen operations in the existing Launch module, the generated OpenAPI contract and SDK, and the typed `launch-brief/v1` field contract for all eight workstreams.
- The [consumer contract](../../../api/workstreams/ws-06/consumer-contract.md#launch-workspace) describes the behavior Intelligence and Website integration depend on.

## Reuse decisions

- Reused launch identity and scope, command sessions, audit events, immutability trigger, document versions, website revisions, course versions, operating authorizations and the launch overview.
- No files, extraction, provider, generation accounting, renderer or template code was added. Documents are referenced by exact version.
- The public proposal operation cannot claim assistant origin. The database command that accepts it is ready for Intelligence.

## Verification

Local disposable PostgreSQL 18.7:

- `db:verify`, `db:apply` (438 tables), `db:scenarios` including `launch_foundation.sql`, and `db:migration-equivalence` for fresh install, historical upgrade and compiled catalog.
- `launch-workspace.test.ts` through the generated SDK as `becomuna_api_runtime`: Website & Brand and Programs & Curriculum from empty to approved, concurrent edits, replay, protected decisions, proposals, redaction, denials, revoked authority, and identical readback after an API restart. No provider is configured in this journey.
- The existing `launch-workflows.test.ts` journey and the contract unit tests.

## Remaining work

- Assistant proposals belong to WS-LAUNCH-INTELLIGENCE.
- A represented person is not recorded on launch input, because launch commands act only for the signed-in administrator.
- Linking covers website revisions, course versions and document versions. Other workstreams link documents until their owning domains expose exact versions.
- No Brentwood consumer was added.
- Website authoring, preview and publication remain gated in WS-LAUNCH-STUDIO. Draft PR #114 is untouched.
- Primary application remains a separately authorized gate.

## References

- Issue #118; PR #114; PR #124; [work specification](../../work/LAUNCH-FOUNDATION.md).
