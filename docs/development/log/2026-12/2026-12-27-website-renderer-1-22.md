# Website renderer 1.22.0 adopted (0195, 0196)

Date: 2026-12-27. Product owner directed: "Yes. Merge and migrate to production", which also approved the eleven designs of website-templates 1.22.0.

## Meaningful changes

- `packages/website-renderer/bundle/` is replaced byte for byte with the locked `reference-1.22.0` archive from Website Templates main `19eb501d` (manifest SHA-256 `85dfdf823bd04e02b7443b277988b38c4a699c7457baf1890afa64148eb983cf`). Each design arranges its home page its own way, wide headers keep their links on one line, and a class page presents its facilitator once.
- `site-renderer.mjs` pins 1.22.0, delivers the home arrangement styles and tracks the person a detail page already presents.
- The release opens sub-page menus from a scripted button. Published sites run no scripts, so the adapter opens a menu on hover or keyboard focus from 800 px with a mouse or trackpad. Touch and narrow screens keep every sub-page listed.
- Migration `0195-website-renderer-1-22` trusts the 1.22.0 identity beside the earlier ones. Migration `0196-website-design-catalog-1-22` seeds its 11 design packs and retires the earlier published v2 packs. Both are release-first.

## Verification

- Run locally: the renderer, bundle, reference, browser and design catalog suites; lint, types and formatting; migration, documentation and ecosystem checks; and, on a disposable PostgreSQL 16 (CI uses 18), all 196 migrations, migration equivalence, the database scenarios and the template install and launch integration tests.
- In Chromium, the sandboxed document with a live offering showed no horizontal overflow at 320, 800, 1080 and 1280 px in all 11 designs. All 66 sub-page menus opened on hover and by keyboard and stayed on screen, and each class entry opened its page with one action.

## Remaining work

- 0195 and 0196 were [applied to primary](2026-12-27-primary-0195-0197.md) later that day.
- A sub-page menu opened by hover closes when the pointer or focus leaves; Escape does not close it, because the document runs no scripts.
- Upstream 1.22.0 merged without GitHub Actions, the full browser acceptance matrix or independent review.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Renderer README](../../../../packages/website-renderer/README.md)
