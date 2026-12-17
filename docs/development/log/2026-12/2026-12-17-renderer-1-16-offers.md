# December 17, 2026 — Renderer 1.16.0: offerings inside site designs

Owner direction: adopt the website-templates offer presentation in Becomuna, accepting that installed v2 design packs must be reinstalled.

## Meaningful changes

- **Bundle:** `packages/website-renderer/bundle` is now website-templates `reference-1.16.0` (upstream `136004abd40d73dac6a9a5d7161ecd9b95c68056`, manifest sha256 `6c2c37eb46eb1c7e17e0155fd171b12a2525c02234313d9f8aaa5604eea4415e`), imported byte for byte. Seven files changed from 1.15.0, including the new `offer.mjs` and `becomuna-offerings.mjs`. Consumer evidence was regenerated as `evidence/reference-1.16.0-consumer-evidence.json`, and the upstream offer and binding suites were ported into `reference-tests/`.
- **Adapter (`site-renderer.mjs`):**
  - Pages accept `offerings: 'open-registration'`, the only allowed value.
  - `renderSiteSnapshot(snapshot, { offerings })` binds the live `listPublicWebsiteOfferings` response through the bundle and puts those items ahead of the page's authored items.
  - The snapshot definition and `definitionDigest` are unchanged.
  - Tenant items still cannot carry `offer`.
  - `assertDeliverable` allows only fragment links and `<appOrigin>/discover/<uuid>` links that have `target="_top"` and `rel="noopener noreferrer"`.
  - The result reports `offerings: { pageIds, count }`.
- **API:**
  - New optional setting `PUBLIC_APP_ORIGIN` (bare HTTPS origin).
  - Published readback (`resolvePublicWebsite`) reads offerings in the same read-only transaction and passes them to the renderer. Preview shows authored items only.
  - The website compiler now always adds a `programs` collection page ("Programs") bound to offerings, followed by the brief's planned programs.
  - OpenAPI is unchanged.
- **Web:**
  - A rendered site that embeds offerings gets `sandbox="allow-top-navigation-by-user-activation"`, so Buy and Register leave the frame on a click.
  - Such a site no longer shows the separate offerings panel. Other sites keep `sandbox=""` and the panel.

## Verification

- `node --test packages/website-renderer/site-renderer.test.mjs packages/website-renderer/reference-tests/*.test.mjs` passed 118/118. New tests cover:
  - offers rendered across all 11 packs, with one governed action and an unchanged digest;
  - no change when no page is bound;
  - rejection of tenant-authored offers, other binding values and bad origins.
- API unit tests passed 320/320. Web `public-website.test.ts` passed 4/4. Typecheck, lint and `brentwood:check` passed.
- Chromium check: a Focus site in a frame with `sandbox="allow-top-navigation-by-user-activation"`. Clicking Buy navigated the top level to `https://app.becomuna.test/discover/<id>`.
- `renderer-browser.test.mjs` fails 3/3 both before and after this change (environment), so it was not used as evidence.

## Remaining work

- The renderer identity changed. Reinstall every installed v2 pack; until then those sites fail closed.
- Existing website revisions have no bound page until they are recompiled from the brief.
- `PUBLIC_APP_ORIGIN` must be set in each environment.
- Dates use UTC because the offering contract carries no site time zone.
- There is no disposable-database integration run of embedded readback, and no deployed acceptance.

## References

- [Commerce workstream](../../work/COMMERCE.md)
- [Renderer artifact](../../../../packages/website-renderer/bundle/)
