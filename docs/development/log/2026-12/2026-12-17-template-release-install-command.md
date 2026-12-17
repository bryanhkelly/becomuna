# Template release install command recovered

## Meaningful changes

- Recovered the Launch Studio M2 registry install command from the unmerged branch `cursor/launch-studio-m2-m3-completion-a00f` (closed PR #174). Main already had the release validation (`validateTemplateReleasePayload`) and frozen migration `0076`, but nothing called the registry.
- New operation `installWebsiteTemplateRelease`, `POST /api/v1/organizations/{organizationId}/website-template-releases`:
  - It validates that the payload is the complete membership of one approved release (manifest digest and source revision).
  - It then registers each pack through `ws06_register_installed_template_pack` with deterministic template and version ids, so a repeated install replays.
- Authority: template releases are global, so the API admits only a caller who holds both `manage_organization` and the platform operator permission `establish_organization` in the selected organization. Frozen `0076` re-checks organization management in the database.
- The branch's in-place rewrite of `0076` to platform-gated authority was not recovered. `0076` is frozen and applied to primary. Moving the gate into the database, together with v2 pack acceptance, belongs to reserved successor `0111`.

## Verification

API typecheck, ESLint, Prettier, `architecture:check` and the contract alignment test passed. OpenAPI and the SDK were regenerated from the registered routes.

## Remaining work

- The branch's disposable integration tests (`website-template-install`, M3 Scenario A) were not ported, and no install has been run against a disposable database.
- `0076` accepts `becomuna-website-pack/v1` only. v2 bundles are rejected until `0111`.
- The candidate portfolio v0.1.0 release files from the branch were not recovered, because main pins the v2 composition bundle.
- An owner decision is still open: whether install authority should move fully into the database (platform permission) in `0111`.

## References

- [Website renderer work](../../work/WEBSITE-RENDERER.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
