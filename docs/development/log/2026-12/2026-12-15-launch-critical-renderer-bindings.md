# December 15, 2026 — Critical Launch website binding and release validation

## Meaningful changes

Owner explicitly requested the critical Launch blockers. Extend the merged renderer with a single shared page/document implementation, exact immutable template/brand/content snapshot binding, strict data-only release dry run and trusted provenance checks. Wire both existing authorized public/preview snapshot projections to the renderer only for the new explicitly installed contract kind. Existing legacy identities remain unchanged. The authenticated preview and public consumer use a sandboxed, script-free public document; no alternate renderer or tenant-specific code. The embedded document supports internal fragment navigation; direct host page routing/SEO is separate.

## Verification

Add deterministic release validation, two-institution cross-pack smoke render and byte identity tests, negative provenance/path/media cases and actual Chromium sandbox navigation in the existing renderer suites. Added a direct regression of the Launch readback projection, including legacy and invalid installed-contract handling. The renderer identity pins its identity implementation as well as the schema, renderer and binding. CI is required on the exact integration revision. No newly approved or installed pack is assumed; the typed API readback is a consumer seam, not proof of a real installed template. No new route or generated artifact edited.

## Remaining work

Independent portfolio and renderer contract approval; canonical registry transaction for staged validated releases with immutable versions, explicit activation/deactivation, idempotency and restricted-role tests; pre-publication validation of new typed revisions (must not activate a pack until that gate exists); actual persisted preview/public readback of an approved pack and source-derived website, safe operational actions, authorized image bytes and direct public page routing. No primary migration, actual pack activation, external spend or deployment. Coordinate #114/#115; do not merge historical compiler wholesale. AI job admission and source redaction await WS-00 allocation (#154/#149).

## References

- [Merged renderer #116](https://github.com/bryanhkelly/becomuna/pull/116)
- [Portfolio coordination #115](https://github.com/bryanhkelly/becomuna/issues/115)
- [Template installation brief](../../intake/template-install/EXECUTION-BRIEF.md)
