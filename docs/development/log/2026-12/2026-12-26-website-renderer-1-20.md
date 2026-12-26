# Website renderer 1.20.0 adopted (0187, 0188)

Date: 2026-12-26. Product owner directed: "move the pin do all of the necessary work".

## Meaningful changes

- Website Templates reference 1.20.0 keeps a governed offer on the editorial collection spotlight, so Campus, Folio and Heritage still show the purchase or registration action when a live offering is the first item. Becomuna vendors that release rather than 1.19.0, which dropped the action.
- `packages/website-renderer/bundle/` replaced byte for byte with the locked `reference-1.20.0` archive from Website Templates main `f4b5cd7daabae4f3c84bc7f1a54b7feabf604a97` (manifest SHA-256 `3df74a32a5c46ddfb59a3593e94586cd5353213fc63f80754194b9367b89e7de`, inventory `1cece071…`, renderer `b60c948b…`).
- `site-renderer.mjs` pins 1.20.0. Installed `becomuna-website-pack/v2` contracts must match the pin exactly, so a website revision saved against 1.17.0 fails closed until it is saved again against a 1.20.0 design pack.
- Migration `0187-website-renderer-1-19` adds the 1.20.0 identity to `becomuna_auth.ws06_trusted_template_release` beside 1.16.0 and 1.17.0. The id was allocated for the 1.19.0 pin and is reused for the release actually adopted. It only widens the trusted set, so it may be applied to primary before the API release.
- Migration `0188-website-design-catalog-1-19` seeds the 11 design packs of the 1.20.0 release and retires the previously published v2 pack versions. It is release-first: apply it after the API that pins 1.20.0 is released.
- Evidence `evidence/reference-1.20.0-consumer-evidence.json` is the upstream consumer report. The collection, offer and renderer reference tests are ported from the 1.20.0 source.
- Information, campaign and landing pages no longer fail closed solely for demonstration fallback copy, because 1.18.0 stopped emitting that copy. Forms, search and schedules still fail closed.

## Verification

- Renderer suites (`site-renderer.test.mjs`, `reference-tests/`, catalog test): 127/127 passed. The vendored bundle matches manifest `3df74a32…` and reproduces the 418-case consumer report.
- `db:verify`, `migrations:check` (188 migrations), `docs:check` and `docs:test` passed.
- `ecosystem:check` passed bundle bytes, 0187 trust, and source `f4b5cd7d` on Website Templates main.
- Disposable PostgreSQL 16: compiled schema applied; `db:scenarios` passed; a fresh migration chain recorded 0187 and 0188 and left 11 published 1.20.0 packs with the 11 earlier 1.17.0 versions retired.
- `website-template-install` integration tests: 4/4 passed, including preview, publication and public readback of every pack.
- Website Templates `npm test` 178/178 and reference 1.20.0 packaging passed before that release merged. Actions jobs on that repository still acquire no runner. Becomuna `verify` and `browser-regression` are the remaining exact-revision gate. PostgreSQL 18 CI was not repeated locally.

## Remaining work

- Apply `0187` to primary only with separate owner authorization. Release the API that pins 1.20.0 before applying `0188`. Neither migration is applied to primary in this change.
- Re-save and republish website revisions that still name a 1.17.0 design pack.
- Draft preview still does not bind live offerings. Tenant media remains unbound.
- Website Templates Actions jobs still acquire no runner.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Renderer README](../../../../packages/website-renderer/README.md)
- [Website Templates 1.20.0](https://github.com/bryanhkelly/website-templates/pull/10)
