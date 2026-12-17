# WS-WEBSITE-RENDERER: Canonical public website rendering foundation

Read [STATE.json](../STATE.json), [AGENTS.md](../../../AGENTS.md) and the [execution brief](../intake/website-renderer/EXECUTION-BRIEF.md). Explicit owner dispatch authorizes scoped work; do not edit the paused Launch Studio branch.

## Outcome

One public website renderer and versioned declarative design-pack contract, exported as a reproducible artifact for the independent website-templates project and used by Becomuna preview/publication.

## Acceptance

Prove distinct design packs render the same content, the same pack renders different website hierarchies and page names, supported patterns are reusable, and invalid definitions fail closed. Preserve existing seven identities and published revisions. Provide exact schema and renderer artifact, fixture evidence, accessibility and browser results, CI and independent review. No GPT orchestration, installer or portfolio selection in this assignment. Update permanent authorities and retire the transient package upon acceptance.

## Owner refinement (2026-12-15)

The renderer owns supported rendering capabilities; the registry owns available, versioned declarative definitions; the website specification owns composition, information architecture, selected identities and content/action bindings. Distinguish a site design pack (visual language/defaults), reusable page composition (ordered regions and component tree), governed component/variant definitions (implemented capabilities), and intent metadata (recommendation, not executable dispatch). A page can combine multiple purposes. Neither ten nor fifteen page intents is a runtime vocabulary or an exhaustive catalog. The fewer-than-20 design-pack goal is portfolio curation only, not an engine or registry ceiling.

Implement the next version using dynamic registry lookup and recursive governed composition; prove data-only extension, intent independence, prior snapshot compatibility and actual browser/CI acceptance per revised execution brief. Existing 0.1.0 remains a candidate with fixed vocabulary; no final acceptance implied.

## Owner decision and ledger (2026-12-17)

Becomuna is the home of the public website renderer; the stronger website-templates reference implementation was brought over rather than extended in parallel. See [development log](../log/2026-12/2026-12-17-canonical-composition-renderer.md).

| Item                                                                                                                                     | State                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Reference release 1.15.0 vendored byte-for-byte in `packages/website-renderer/bundle/`, manifest digest pinned                           | Implemented, locally verified                                                              |
| Exact agreement with upstream consumer evidence (418 renders) from the vendored bundle                                                   | Locally verified                                                                           |
| 94 upstream reference tests ported (`reference-tests/`)                                                                                  | Locally passing                                                                            |
| `becomuna-website-pack/v2` adapter: strict input, script-free single document, fail-closed operational components and demonstration copy | Implemented, locally verified                                                              |
| Launch preview/published readback dispatch (`delivery.mjs`), web sandboxed frame accepts v2                                              | Implemented; unit-tested, not exercised against a database                                 |
| Sandboxed-frame browser navigation, 11 packs × 3 widths                                                                                  | Locally passing (headless shell 1243); CI not yet run                                      |
| Install payload dry run for v2 packs and v1 approved releases (ported from PR #174)                                                      | Implemented; no registration                                                               |
| Registry install command `installWebsiteTemplateRelease` for v1 approved releases (recovered from PR #174 branch)                        | Implemented on main; platform operators only; no disposable or primary install run yet     |
| Registry installation of v2 packs                                                                                                        | Blocked: migration 0076 accepts only `becomuna-website-pack/v1`; successor `0111` required |
| Tenant media, self-hosted fonts, operational form/search/schedule bindings, v2 authoring                                                 | Not started                                                                                |
| CI `verify` and `browser-regression`, independent review, primary installation                                                           | Outstanding                                                                                |

Candidate 0.1.0 remains resolvable for any pinned v1 snapshot and its files are unchanged.
