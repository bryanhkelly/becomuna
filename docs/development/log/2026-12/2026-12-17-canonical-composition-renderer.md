# Canonical composition renderer imported into Becomuna

## Meaningful changes

Product owner decision: Becomuna is the right home for the public website renderer; the website-templates code is stronger and was brought over. Base revision `7a90fa7654dc5860bbe388f684d6f233b5f8e45e`.

- Comparison. Candidate 0.1.0 (`renderer.mjs`, 348 lines) renders generic text/hero/collection sections with eight global layout combinations and rejects five page intents. The website-templates reference renderer (release `reference-1.15.0`, upstream `0936c8099f23cd44eef2a5049927ee310dbff0a4`) traverses 58 declarative compositions with nested `composition-ref`, repeated page items and a governed 25-component vocabulary, validates presentation variants, bounds depth/nodes/strings, and ships 94 tests. Both escape all tenant text into double-quoted attributes; the reference does not escape `'`, which is safe because it never emits single-quoted attributes. The reference emits scripts, Google Fonts links, practice forms and demonstration fallback copy, so it is not directly publishable.
- `packages/website-renderer/bundle/`: the exact 127-file release inventory plus manifest (`4ec4e55e…beb68`). `site-renderer.mjs` verifies every byte before importing bundle code, validates strict tenant input and installed `becomuna-website-pack/v2` contracts, renders a single script-free CSP document with in-frame navigation and namespaced IDs, and fails closed for `form-block`, `search`, `schedule` and reference demonstration copy.
- `delivery.mjs` is now the Launch preview/published readback entry, dispatching by exact kind; candidate 0.1.0 bytes are unchanged. The web sandboxed frame accepts v2 output.
- From PR #174 (not merged; stale history): `validateTemplateReleasePayload` and its declarations, `identity.d.mts`, and an install payload dry-run script now also covering the pinned v2 release. Its platform install route, service, repository call, integration tests, harness and synthetic committed release were not ported: they depend on its edit of frozen migration 0076 (platform permission, removed organization parameter).

## Verification

Local only, on this worktree; no database or CI run.

- `node --test packages/website-renderer/renderer.test.mjs packages/website-renderer/artifact.test.mjs packages/website-renderer/site-renderer.test.mjs packages/website-renderer/reference-tests/*.test.mjs`: 118 pass. Includes exact reproduction of upstream consumer evidence (418 cases), tamper rejection, contract tamper/downgrade, cross-pack and cross-institution rendering, escaping, strictness and payload membership.
- `BECOMUNA_CHROMIUM_EXECUTABLE=<headless shell 1243> node --test --test-name-pattern="composition renderer" packages/website-renderer/renderer-browser.test.mjs`: pass (11 packs × 320/768/1280 px in a `sandbox=""` frame, navigation, one visible main, no overflow, no network). The two existing browser cases were not run locally (pinned Playwright browser unavailable).
- `npm test -w @becomuna/api` (286 pass), `npm test -w @becomuna/web` (154 pass), `npm run typecheck`, `npm run lint`, `npm run format`, `npm run architecture:check`, `npm run brentwood:check`, `npm run docs:check`.
- The SHCU editorial draft (19 pages) renders on all 11 product packs except `getting-started` (information compositions emit layout meta copy) and `search` (no operational binding). This used the draft from the SHCU repository; it is not committed here.

## Remaining work

- Successor migration required before any v2 pack can be registered: `ws06_register_installed_template_pack` must also accept `becomuna-website-pack/v2` (validate `pack.id = p_code`, release `fileSha256` and `manifestSha256`, `packSha256`). Install authority (organization manager today versus a platform permission as proposed in #174) is an owner decision. Do not edit 0076.
- No v2 authoring path: a site revision must be created with `{ website }` content and v2 brand tokens; Launch brief compilation produces only v1.
- Tenant media, self-hosted fonts and operational form/search/schedule bindings are not implemented. Any bundle copy change requires a Becomuna-cut release with a new pinned manifest; reinstalling packs follows from the renderer identity.
- CI, independent review and primary installation are outstanding.

## References

- [Website renderer work record](../../work/WEBSITE-RENDERER.md)
- [Template install work record](../../work/TEMPLATE-INSTALL.md)
- [Renderer package](../../../../packages/website-renderer/README.md)
- [SHCU scenario](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
