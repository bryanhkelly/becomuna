# Draft and saved website preview bind live offerings

Date: 2026-12-26. Product owner directed that unpublished preview show the Programs page a visitor will see, and that this preview not be blocked by environment variables. Website Templates and the pinned renderer were left unchanged.

## Meaningful changes

- Migration `0189-site-website-preview-offerings` adds `ws06_site_website_offerings` and `ws06_site_website_time_zone` for an editor who manages the site, and `ws06_preview_website_offerings` and `ws06_preview_website_time_zone` for a live preview grant. Both use the same open-registration disclosure as `public_website_offerings`. Neither requires a published hostname or a published revision.
- Draft rendering and saved preview bind those offerings into pages marked `offerings: open-registration`. When `PUBLIC_APP_ORIGIN` is unset, preview offer links use `https://preview.becomuna.invalid`. Published delivery still embeds offerings only when `PUBLIC_APP_ORIGIN` is set.
- Media on a saved preview is unchanged. An unsaved draft still has no revision assets, and the pinned composition renderer does not take media as delivery input.

## Verification

- `compile_schema.py --check`, `migrations:check` (189 migrations) and `docs:check` passed.
- `apps/api` typecheck passed. `website-rendering.test.ts`: 5/5, including preview HTML that names the live offering and the preview origin while `PUBLIC_APP_ORIGIN` is unset.
- Disposable PostgreSQL: compiled schema applied; `scenarios/site_website_preview_offerings.sql` passed (site editor reads the open offering; another site, another tenant and a closed window do not; the application role cannot call the helper).
- `website-template-install.test.ts` “every installed pack previews, publishes and serves publicly” passed. Draft rendering and saved preview HTML included `Harbor offering` and `/discover/{deploymentId}` with no hostname and no `PUBLIC_APP_ORIGIN`. Draft rendering still wrote no revision.

## Remaining work

- Apply `0188` and then `0189` to primary after the API that uses them is released. `0189` cannot be applied before `0188`.
- Bind saved revision media into composition HTML only if the renderer later accepts media delivery. That is renderer work and is out of this change.

## References

- [Website studio previews](2026-12-23-website-studio-previews.md)
- [Build and release](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
