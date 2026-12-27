# Website renderer 1.23.0 adopted (0213, 0214)

Date: 2026-12-27. Product owner directed: "Yes adopt 1.23.0 merge and migrate to production".

## Meaningful changes

- `packages/website-renderer/bundle/` is replaced byte for byte with the locked `reference-1.23.0` archive from Website Templates main `57b05ebb` (manifest SHA-256 `d6a158cc1dba9a9c57906a6ff1e10494c88a253a14cea505356e6857093c8cd5`). The Classic home page no longer opens with the entries it lists again below; its three opening links lead to the class list, team and information pages. The other ten designs are arranged as in 1.22.0.
- `site-renderer.mjs` pins 1.23.0. Its delivery rules are unchanged.
- Migration `0213-website-renderer-1-23` trusts the 1.23.0 identity beside the earlier ones. Migration `0214-website-design-catalog-1-23` seeds its 11 design packs and retires the earlier published v2 packs. Both are release-first.

## Verification

- Run locally: the renderer, bundle, reference, browser and design catalog suites; lint, types and formatting; migration, documentation and ecosystem checks; and, on a disposable PostgreSQL 16 (CI uses 18), all migrations, the database scenarios and the template install and launch integration tests.
- In Chromium, the sandboxed document with a live offering showed no horizontal overflow at four widths from 320 to 1280 px in all 11 designs, and every sub-page menu and class page opened.

## Remaining work

- Release the API that pins 1.23.0, then apply 0213 and 0214 to primary.
- Upstream 1.23.0 merged without GitHub Actions or independent review. The full browser matrix passed for 1.22.0 and was stopped at the owner's request for 1.23.0.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Renderer README](../../../../packages/website-renderer/README.md)
