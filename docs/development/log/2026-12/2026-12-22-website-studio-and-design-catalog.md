# Website studio and design catalog in Launch Studio

Date: 2026-12-22. Product owner directed: "Seed the designs", then "adopt the six-step website studio in launch studio. update the copy", then "fix the site leader brand permission and do the db work. get everything in main". WS-06.

## Meaningful changes

- **0176-website-design-catalog.** The forward artifact registers the 11 `becomuna-website-pack/v2` design packs of the pinned renderer 1.17.0 release (atlas, bright, campus, classic, commons, community, focus, folio, heritage, modern, summit) as published templates, so every database built from main offers them without an install. `scripts/website-design-catalog.mjs` generates it from the same bundle the install route accepts. Each pack must pass `ws06_trusted_template_release`; an install of the same release later replays instead of duplicating, as in 0108, and the original seven templates remain. The renderer identity digests (adapter, verifier, identity) hash the bytes of three renderer files; a Windows checkout had converted them to CRLF, so the first artifact carried digests the Linux API never computes. `.gitattributes` now keeps those files LF everywhere, and the artifact was regenerated (schema `9ffc4aed…b2e4`). 0176 derives template ids as `md5('becomuna-design:' || code)`, which is not the install route's id for the same code, and the registry refuses a second identity for a code, so a later renderer upgrade would have refused all 11 designs. 0176 is applied to primary and frozen, so the install route now keeps the id of a template that already exists (`template-install.ts`); the renderer-upgrade integration test proves it.
- **0177-site-website-studio-read.** `ws06_list_site_websites` and `ws06_list_website_revisions` read, for a person who manages the site, the site's websites and a website's revisions newest first, with template version, brand version, brand tokens, content and whether the revision is published. The API serves them as `listSiteWebsites` (GET `/sites/{siteId}/websites`) and `listWebsiteRevisions` (GET `/websites/{websiteId}/revisions`). It also replaces `ws06_publish_brand_with_media`: brands belong to the organization and publishing one required organization management, so a site leader could create the website but not save its brand. An editor who manages only the site may now publish a new brand, or a new version of a brand only that site's websites use (private `ws06_publish_site_brand`); organization managers keep the unchanged path, and a brand another site's website uses stays theirs.
- **Brentwood ef4c1e6c.** `WebsiteBrandWorkspace` gains an optional `studio`: the six steps (Brand Identity, Choose Wireframe, Visual Identity, Content Consent, Your Content, Review & Finish) author the draft, and Review & Finish saves it and holds the workspace's real preview, approval, publication, domain and Go Link forms in place of the synthetic lifecycle. The legacy template select is shown only when templates are given. The Choose Wireframe copy no longer says "seven structural designs", and the publish dialog no longer calls the lifecycle "synthetic". Brentwood main was fast-forwarded to it and the exact build promoted.
- **Web.** When design packs are installed, the website step renders the studio over the site's latest website. `apps/web/src/lib/website-studio.ts` compiles a draft into the revision content `{ website }` (website-templates-website/v1) and website-templates-brand/v1 tokens, and restores the draft from them. Saving creates the website on first save, a brand version only when the palette or typography changed, then the revision for the chosen design. The brand is named after the website, which keeps its name, so changing the site identity continues the same brand.

## Verification

- `scripts/website-design-catalog.test.mjs` keeps the 0176 artifact equal to the bundle. The `website_design_catalog` scenario checks the seeded catalog.
- The `website_site_brand` scenario: a site-only administrator publishes, uses, continues and replays the site's brand; is refused at another site and for a brand another site's website uses, with nothing written; the organization administrator continues any brand; `becomuna_app` cannot call the private path.
- `apps/web/tests/website-studio.test.ts` renders a full and a minimal draft through the pinned renderer for all 11 designs, every typography and every palette, and checks that a saved revision restores the draft exactly.
- `apps/api/tests/integration/website-template-install.test.ts` expects the designs before any install, a replaying install, both new reads for the site manager and 403 for a learner.
- The browser regression lists the designs, then as the site leader chooses Atlas, writes the content, saves a revision through the canonical API and checks that the reload reopens it.
- Locally: web tests (379), typecheck, lint, the drift test, `brentwood:check`, `brentwood:pages` and `brentwood:audit` pass.
- Rehearsal: on a Neon branch of primary (`rehearse-0176-0177`), 0176 and 0177 applied in one transaction after 0175, and the `website_site_brand`, `website_design_catalog` and `launch_foundation` scenarios passed against it.

## Remaining work

- Choose Wireframe shows each design's name and principle, not a rendered wireframe; Becomuna supplies no `renderWireframe` yet.
- Content Consent does not read the site's recorded Site Story consent; it shows reuse as not authorized and links back to Launch Studio.
- Fonts and media choices are not offered: the renderer's brand has typography roles only.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
