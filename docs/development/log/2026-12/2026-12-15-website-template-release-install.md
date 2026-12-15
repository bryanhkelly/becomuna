# December 15, 2026 — Versioned website template release install (M2)

## Meaningful changes

Added migration `0076-website-template-release-install` with `becomuna_auth.ws06_register_installed_template_pack` so validated design packs register in the global template registry under manager authorization with idempotent replay by `version_id` / `fileSha256`. Implemented API module `template-install.ts` (directory validation via `validateTemplateRelease`, persisted install via `installTemplateReleasePacks`), repository wiring, and `POST …/website-template-releases` (`installWebsiteTemplateRelease`). Added operator helper `scripts/website-template-install.mjs` to validate a release directory locally and emit the JSON body for the protected install route. Extended renderer TypeScript declarations for release validation.

## Verification

`npm run build:api`, `contracts:generate`, and `sdk:generate` succeed. `apps/api` foundation migration checksum test passes with manifest `schemaSha256` `6e9b27216c07b3e6f8ccfa31e89a4676aa8a3404df89c717503144ae4ad6cca4` for `0076-website-template-release-install`. Disposable integration test `website-template-install.test.ts` exercises install, replay, and `listWebsiteTemplates` (requires `BECOMUNA_DISPOSABLE=1` and Postgres).

## Remaining work

M3 Scenario A vertical slice: disposable DB journey from `website_brand` brief through install, brief-bound revision, preview and publication readback. WS-00 coordinator registration of `0076` on primary `becomuna_v1` after isolated proof. Optional API rejection test for incompatible pack contracts at install time (release validator already covers directory proofs).

## References

- [Launch milestones](../../intake/launch-studio/MILESTONES.md)
- `packages/database/schema/forward/0076-website-template-release-install.sql`
- `apps/api/src/modules/launch/template-install.ts`
