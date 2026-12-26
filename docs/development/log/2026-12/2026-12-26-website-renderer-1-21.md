# Website renderer 1.21.0 adopted (0191, 0192)

Date: 2026-12-26. Product owner directed: "adopt 1.21.0 in becomuna and merge to main".

## Meaningful changes

- `packages/website-renderer/bundle/` is replaced byte for byte with the locked `reference-1.21.0` archive from Website Templates main `30264187` (manifest SHA-256 `26ae29804e9cc7a88152aa78761808d1ef2ebb01e855c83bb88e2d574f57ffa3`). Only the detail layout and offer modules changed: a detail page presents the governed offer its item carries.
- `site-renderer.mjs` pins 1.21.0. Installed contracts must match the pin exactly, so a website revision saved against an earlier design pack fails closed until it is saved again.
- Migration `0191-website-renderer-1-21` trusts the 1.21.0 identity beside 1.16.0, 1.17.0 and 1.20.0. Migration `0192-website-design-catalog-1-21` seeds its 11 design packs and retires the earlier published v2 packs. Both are release-first and follow 0188 to 0190.
- The upstream consumer report is added as `evidence/reference-1.21.0-consumer-evidence.json`, and the detail offer test is ported.

## Verification

- Run locally: the renderer, bundle, reference and design catalog suites; `db:verify`; `migrations:check` (192 migrations); `docs:check`; `docs:test`; and `ecosystem:check` for the bundle bytes, 0191 trust and source revision on Website Templates main.
- Not run locally: applying the migrations to a database, database scenarios, API integration and browser regression. The first canonical `verify` run stopped at lint on an unused test variable, since fixed. The owner then directed the merge without waiting for `verify` and `browser-regression`, so read their results on main. On `77f11f2`, `browser-regression` passed and `verify` failed two integration assertions that counted two catalog releases; the expected counts now include this third release. The merge includes #275, on which this change is built.

## Remaining work

- Release the API that pins 1.21.0, then apply 0188 to 0192 in order with separate owner authorization. None is applied to primary.
- Re-save and republish website revisions that name an earlier design pack.
- Delivery binds live offerings only to pages marked `open-registration`. A class detail page shows an offer only once Becomuna binds one offering to it; that binding is not part of this change. Since done: [class detail pages](2026-12-26-class-detail-pages.md).
- Upstream 1.21.0 merged without GitHub Actions, full browser acceptance or independent review.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Renderer README](../../../../packages/website-renderer/README.md)
