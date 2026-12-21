# Website renderer 1.17.0 adopted (0163)

Date: 2026-12-21. Product owner directed: adopt the latest Website Templates renderer.

## Meaningful changes

- `packages/website-renderer/bundle/` replaced byte for byte with the locked `reference-1.17.0` archive from Website Templates main `2ccf1ac2ace1f0824f1a5d01f057e051bf7895c7` (manifest SHA-256 `3aac4173fd40de622f1fbfe4cca10f99a9ce853a313db4da23c77809fcf00791`, inventory `25ee4a12…`, renderer `0fb88936…`). 1.17.0 adds public activity classification attributes (`data-activity-*`) to pages, navigation, search, filters, calendar and offer actions, plus small layout fixes. The attributes are markup only: nothing collects visitor activity (deferred WS-PUBLIC-ACTIVITY-METADATA).
- `site-renderer.mjs` pins 1.17.0. Installed `becomuna-website-pack/v2` contracts must match the pin exactly, so any 1.16.0 pack installed elsewhere must be reinstalled; a read of primary on 2026-12-21 found none (all seven stored template versions are legacy v1 contracts).
- Migration `0163-website-renderer-1-17` adds the 1.17.0 identity to `becomuna_auth.ws06_trusted_template_release` beside 1.16.0. It only widens the trusted set, so it may be applied to primary before the API release.
- Evidence `evidence/reference-1.17.0-consumer-evidence.json` replaces the 1.16.0 report. The changed upstream reference tests (becomuna-offerings, interactions, offer, renderer, schedule, visitor-journeys) and the new validate-activity-markup test are ported with import paths only. The live-offerings expectation now includes `data-activity-action="website.offer.purchase"`.
- `.gitattributes` marks the bundle `-text`: on a Windows checkout with `core.autocrlf`, line-ending conversion changed bundle bytes and the digest check refused the whole bundle.

## Verification

- Upstream consumer verification (`tools/verify-consumer-bundle.mjs`) at `2ccf1ac2` passed: 418 SHCU cases across 11 product packs at 320 and 1280, 4,345 further fixture and brand renders, and 88 authored-input renders, all from the extracted locked archive. On Windows the archive could not be rebuilt byte-identically, so the run extracted the committed locked archive (identical to the blob at `2ccf1ac2`) instead of reproducing it; the upstream tool also needed forward-slash paths for tar. Both changes were made in a scratch copy only.
- Renderer suites (`packages/website-renderer/*.test.mjs` and `reference-tests/`): 136 of 144 pass locally. The failures are environment only: the symlink and linked-file tests need symlink permission on Windows and fail identically on main, and the three browser tests need the Playwright 1.66 browser that is not installed on this machine.
- `npm run migrations:check` (163 migrations agree), `npm run db:verify`, and `npm run ecosystem:check`: bundle bytes, the 0163 database trust and the bundle source on Website Templates main pass. Only the two SHCU findings fail, as before.
- Canonical CI on the pushed revision is the merge gate.

## Remaining work

- Apply `0163-website-renderer-1-17` to primary (separate owner authorization), then deploy the API that pins 1.17.0.
- Reinstall design packs where 1.16.0 v2 packs exist outside primary.
- Website Templates CI (Actions billing) and independent renderer acceptance.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Renderer README](../../../../packages/website-renderer/README.md)
- [Migration](../../../../packages/database/schema/forward/0163-website-renderer-1-17.sql)
- [Build, release and deployment](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
