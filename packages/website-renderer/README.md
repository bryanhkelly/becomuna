# Public website renderer

## Canonical composition renderer (becomuna-website-pack/v2)

Owner decision (2026-12-17): Becomuna is the home of the public website renderer. The website-templates reference renderer (release `reference-1.26.0`, upstream commit `99c31138e082b56e583ff574ab12b6a63f4283ee`, since 2027-01-02; 1.25.0 from 2026-12-30, 1.23.0 from 2026-12-27, 1.22.0 earlier that day, 1.21.0 and 1.20.0 from 2026-12-26, 1.17.0 from 2026-12-21, 1.16.0 from 2026-12-17, 1.15.0 before) is imported byte-for-byte into `bundle/`: executable modules, 58 governed compositions, the component vocabulary, 12 design packs (11 product + acceptance-only), brand presets, synthetic fixtures and sample assets, plus the release manifest. `site-renderer.mjs` verifies every bundle byte against the pinned manifest digest before importing any bundle code, then owns the production delivery boundary:

- Installed contract `{ kind: 'becomuna-website-pack/v2', renderer, release, pack, packSha256 }`; `renderer` pins the bundle manifest, adapter, verifier and identity bytes. `buildInstalledSiteContract(packId)` produces it; `scripts/website-template-install.mjs --bundle` prints the dry-run install payload. This is the only installable release: `POST /api/v1/organizations/{organizationId}/website-template-releases` accepts only packs byte-identical to `buildInstalledSiteContract`, for an actor with the platform permission `install_website_templates`, and migration 0107 independently accepts only this release identity. Adding a renderer release means pinning its bundle and adding its identity in a successor migration. Snapshot content is `{ website }` (`website-templates-website/v1`), brand tokens are `website-templates-brand/v1`.
- Strict, bounded tenant input: unknown website/page/item/navigation/brand/pack fields, a missing home page, unknown compositions and unresolved references fail closed.
- One script-free embedded document holding every page (`about:srcdoc#site-page-<id>` navigation, per-page namespaced element IDs, CSP `default-src 'none'`). No remote fonts, images or scripts. Tenant media is not yet mapped (reference sample assets never reach tenant output).
- Live public offerings (since 1.16.0): a page marked `offerings: 'open-registration'` receives the current `listPublicWebsiteOfferings` items at public delivery, ahead of its authored items, through the bundle's `becomuna-offerings.mjs` binding. `renderSiteSnapshot(snapshot, { offerings: { response, appOrigin, timeZone? } })`. Offerings are delivery data: the snapshot definition and `definitionDigest` are unchanged. Tenant items cannot carry `offer`. The only non-fragment links allowed are `<appOrigin>/discover/<uuid>` with `target="_top"` and `rel="noopener noreferrer"`. The result reports `offerings: { pageIds, count }` when embedded. The API passes offerings only for published readback when `PUBLIC_APP_ORIGIN` is set; previews show authored items only.
- Public activity metadata (since 1.17.0): rendered pages, navigation and controls carry the reference activity classification attributes. They are markup only; Becomuna collects no anonymous visitor activity (deferred WS-PUBLIC-ACTIVITY-METADATA).
- Reference 1.20.0: page intros no longer print the internal intent, editorial related collections omit the current article, an empty open-registration collection shows a planned-program state, and an editorial collection spotlight keeps a live offering's facts and action.
- Reference 1.21.0: a detail page presents the governed offer its item carries. Delivery supplies that offer through class detail pages, below.
- Reference 1.22.0: each design arranges its home page entries and page links its own way, wide headers keep their links on one line, and a detail page presents its person once. The release opens sub-page menus from a scripted button; this document runs no scripts, so the adapter opens them on hover or keyboard focus with a mouse or trackpad from 800 px. Touch and narrow screens keep every sub-page listed.
- Reference 1.23.0: the Classic home page no longer opens with the entries it lists again below; its three opening links lead to the class list, team and information pages.
- Reference 1.25.0: host pages with bound forms, search and schedules, and an editorial spotlight that links to its page itself.
- Reference 1.26.0: each live offering shows its own way in (Buy, Register, Apply, Ask for a place, Join the waitlist), a closed or not yet open one stays listed with its state, blank sections are left out, and the notice is optional.
- Host pages (since 2026-12-30): `bindHostSnapshot`, `bindHostOfferings` and `renderHostPage` draw one document per page, with its own address. The API authorizes the website and supplies the bindings (`apps/api/src/website-host.ts`). They run no scripts. Published pictures are bound from the revision's media (`apps/api/src/modules/launch/host-media-placement.ts`).
- Class detail pages (since 2026-12-26): when a page is bound to `open-registration`, delivery adds one `detail` page per live offering, with id `offering-<deployment uuid>`. The offering's entry links to it and it carries the same offer. These pages are generated, never stored: they appear and disappear with the live offerings and are absent when no offerings are passed. They are not listed in the footer. An authored page that already uses the id wins. Near the 256-page or 1,500,000-character bound the authored pages and offers are kept and only the earliest offerings get a page. `offerings.pageIds` still lists only the authored bound pages.
- Forms, search and schedules (`form-block`, `search`, `schedule`) work only on host pages. The embedded document shows the page title and says the page works on the published website. Reference demonstration fallback copy fails closed.

`delivery.mjs` is the single entry used by Launch preview and published readback; it dispatches by exact contract kind with no cross-version fallback. Candidate 0.1.0 files below are unchanged so pinned v1 snapshots keep their exact identity.

Tests: `node --test packages/website-renderer/site-renderer.test.mjs packages/website-renderer/reference-tests/*.test.mjs` (`reference-tests/` are the upstream reference suites, ported with import paths only). `evidence/reference-1.26.0-consumer-evidence.json` is the upstream consumer report (418 SHCU-demo renders, 11 packs, 320/1280 px); the test suite reproduces it exactly from the vendored bundle. Changing any bundle byte requires a new manifest and pinned digest, which changes the renderer identity and therefore requires reinstalling packs.

## Candidate 0.1.0 (becomuna-website-pack/v1, pinned legacy)

Independent Node ESM prototype, no runtime dependencies. From repository root run `node --test packages/website-renderer/renderer.test.mjs` and `node packages/website-renderer/build.mjs /tmp/website-renderer-0.1.0`. The output contains schema, renderer, fixtures, eight HTML pages and SHA-256 manifest. Serve pages at their declared routes for navigation; flat HTML output is visual evidence only.

`validate(definition)` returns unused content IDs; `renderPage(definition, pageId)` rejects unused content. Design pack, website hierarchy, brand and content are separate objects. Only internal page references are allowed. This is a candidate, not approved installation or publication contract.

| Intent                                                                     | Candidate scope                                                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Home, landing, category, detail, editorial, contact, information, campaign | Shared text/hero/collection sections; no dedicated intent-specific layouts or live actions |
| Collection, directory                                                      | Grid/list of public text items with optional internal page link                            |
| Comparison, multimedia, schedule, search, form                             | Unsupported; rejected as page patterns                                                     |

Media, authorized operational bindings, DNA metadata, canonical publication adapter, immutable version resolution, external distribution approval, browser/accessibility acceptance and CI are outstanding. Existing publication paths and seven registry identities are untouched. No mapping of CAN OS designs. No changes to PR #114. The two design packs are synthetic studies, not final portfolio options.

## Media binding candidate

A content record may contain up to four image references, each naming source (brand or website), purpose, asset UUID, SHA-256 and descriptive alternative text. The versioned JSON never contains URLs, storage keys or credentials. The trusted delivery adapter supplies `renderPage(definition, pageId, { mediaOrigins, media })` with the exact authorized immutable SiteMediaObject identities (including digest, size and content type) and short-lived signed HTTPS URLs. The renderer rejects missing, ambiguous, substituted or non-raster media, credential-bearing or non-allowlisted destinations and unknown definition properties. This is offline contract support; actual preview/publication authorization, byte verification and signer integration remain with the existing Launch/Files boundary. The current public DTO omits the digest, so do not derive authorization or silently downgrade to matching by purpose. Media-bearing candidate output is not a public deployment or installation approval.

## Pinned snapshot and release dry run

`bindWebsiteSnapshot({ templateContract, brandTokens, content })` composes the exact installed pack, separate immutable brand tokens, and strict public website/content definition. Existing legacy contracts are not remapped. `renderWebsiteSnapshot` uses the same renderer for a script-free navigable embedded document; it pins schema, renderer and binding bytes and rejects private fields or overridden packs. Media options still require trusted delivery bindings.

`node validate-release.mjs DIRECTORY APPROVED_MANIFEST_SHA256 APPROVED_SOURCE_REVISION` validates a flat data-only directory (manifest.json plus 1–19 pack JSON files). The exact external approval digest and commit must be supplied by the operator; an internally self-consistent package is not approval. A manifest has format becomuna-template-release/v1, releaseId, version, sourceRevision, renderer (the exact rendererIdentity()), and packs entries {id, version, file, sha256}. Each file is named <id>.json. Dry run rejects unexpected, linked, nonregular, oversized, changed, incompatible and unapproved files and smoke-renders both institutions using the shared renderer. It returns immutable registry contract candidates with installed=false. It does not write the registry, activate packs, or authorize publication, and since 0107 the registry refuses v1 candidate contracts. This release format is a candidate handoff for portfolio owner review; no final portfolio is implied.

## Next-version architecture (owner decision; not implemented)

The renderer owns supported rendering capabilities; the registry owns available, versioned declarative definitions; the website specification owns composition, information architecture, selected identities and content/action bindings. Distinguish a site design pack (visual language/defaults), reusable page composition (ordered regions and component tree), governed component/variant definitions (implemented capabilities), and intent metadata (recommendation, not executable dispatch). A page can combine multiple purposes. Neither ten nor fifteen page intents is a runtime vocabulary or an exhaustive catalog. The fewer-than-20 design-pack goal is portfolio curation only, not an engine or registry ceiling.

The table above and 1–19 release file constraint describe the existing 0.1.0 candidate/v1 release only. They do not define the target product architecture. The next version must resolve approved registry definitions dynamically, render ordered/nested components with governed primitives, and preserve exact old snapshot compatibility. See [updated execution brief](../../docs/development/intake/website-renderer/EXECUTION-BRIEF.md). No claim of implemented support or acceptance.

## Shared reference renderer consumer rehearsal

The Website Templates v2 executable bundle is an independent candidate, not an installed production renderer. Extract the reviewed archive into an isolated immutable directory using trusted release tooling. Verify the exact source revision, independently recorded manifest SHA-256, and upstream consumer-bundle evidence. Then run:

```sh
node packages/website-renderer/rehearse-reference-bundle.mjs ROOT MANIFEST_PATH SHA256 UPSTREAM_EVIDENCE
```

This executes the bundled renderer in the Becomuna Node environment and requires exact agreement with upstream SHCU page output for every product pack at both acceptance widths. It does not install the candidate, replace published snapshots, enable synthetic forms, or approve a release. A real production adapter must additionally implement authorized operational content and action bindings and preserve the existing preview/publication security boundary. Never run a tenant-supplied archive or an unreviewed executable release.

An optional pair of authored website and brand JSON paths extends the same rehearsal after the upstream baseline matches exactly:

```sh
node packages/website-renderer/rehearse-reference-bundle.mjs ROOT MANIFEST_PATH SHA256 UPSTREAM_EVIDENCE WEBSITE_JSON BRAND_JSON
```

Use reviewed offline draft inputs (for example SHCU's editorial and brand drafts), not real tenant uploads or private data. The verified renderer's own website and shell validators are used. The report preserves the upstream fixture evidence and separately records draft digests, routes, successful render digests, and failures across every product pack and both viewport widths. A failed authored case exits nonzero. This is static acceptance evidence only; it does not approve the candidate, test real browser layout, bind authorized media/actions, or establish a production publication.
