# Template installation repair and primary catalog readback — December 17, 2026

Coordination reset, product-owner directed. Base: main `167234f56b74c55df4fc06cfe535ebbcbbd26fbc`.

## Meaningful changes

### Template installation

Findings at the base revision:

- The dry-run install script (`--bundle`) produced pinned `becomuna-website-pack/v2` contracts for the 11 product packs of renderer 1.16.0.
- The API validated install payloads only as v1 candidate releases, and frozen 0076 accepted only `becomuna-website-pack/v1`. The canonical renderer's packs could not be installed.
- The v1 approval was a caller-supplied manifest digest. Any self-consistent payload was accepted.
- 0076 checked organization management only, although the template registry is global.
- Production `website_template_versions` held only the 7 original seeded templates (no contract kind). No install had ever run there.

Changes:

- **API.** `POST /api/v1/organizations/{organizationId}/website-template-releases` now accepts only packs byte-identical to `buildInstalledSiteContract` from the deployed, digest-verified bundle (`validateSiteReleasePayload`). It requires `install_website_templates` and `manage_organization`. The route and OpenAPI contract are unchanged.
- **Migration `0107-website-template-trusted-install`.** It adds the permission `install_website_templates` to `platform_operator`. It redefines `ws06_register_installed_template_pack` to require that platform permission and organization management (the audit scope). Its trust check, `ws06_trusted_template_release`, accepts only the release identity website-templates-reference 1.16.0, source `136004ab…`, manifest `6c2c37eb…`. Frozen 0076 is untouched.
  - A later renderer release adds its identity in a successor migration along with the pinned bundle.
  - Stored v1 contracts still render.
- **Removed:** the unused v1 payload validator and its test. The install script now has only the `--bundle` mode.
- **Recovered from #174:** the disposable launch harness (with its repository-root path fixed). The new integration test `website-template-install.test.ts` covers:
  - installing all 11 packs, replaying, subset replay and discovery;
  - rejecting changed digests, changed packs, changed file digests and v1 kind, with nothing written;
  - the database trust check rejecting v1 kind, an unknown manifest, another version and a missing pack digest;
  - denial for an organization manager without the platform role and for a teacher;
  - for every one of the 11 packs: create a website, add a revision, preview it, review it independently, publish, activate the domain fixture, and read the public website back. Each pack yields a distinct rendered definition digest.
- **Allocation.** `0107` is allocated to this repair. LiveKit moves to the next eligible id, `0108`. `verify-migration-equivalence.mjs` now expects the added platform permission.

Not recovered: #174's v1 candidate portfolio fixtures (fabricated source revision `c0ffee…`) and its `/platform` route. Both are superseded by the pinned v2 path. The branch `cursor/launch-studio-m2-m3-completion-a00f` may be archived and deleted after this merges.

## Verification

Template installation, local PostgreSQL 16.15 disposable databases, `BECOMUNA_DISPOSABLE=1`:

- the new integration file passed 3 of 3;
- `npm run db:migration-equivalence`: fresh, upgrade and compiled catalogs match;
- `db:verify` passed; `schema.sql` was regenerated;
- docs:check, docs:test, lint, format, typecheck, architecture, Brentwood gates, foundation, status:repo (next candidate `0108`), build, `npm test` (320 + 187 + 66) and smoke all passed.

### Primary catalog and privilege readback

Read-only, on `becomuna_v1` (PostgreSQL 18.7, Neon branch `br-quiet-surf-bedh51zp`). It was compared with a disposable database migrated by the canonical runner from main `167234f5` through `0106`.

- **Identical:** functions (893), policies (38), triggers (141), indexes (2,041), relation structure and RLS (447), and constraints (3,167, excluding PostgreSQL 18's NOT NULL rows).
- **Relation ACLs:** identical after normalizing PostgreSQL 17+ MAINTAIN, with digest `d3fed52a…`.
- **Deployment-provisioned difference:** `becomuna_api_runtime` has USAGE on `becomuna_auth`.
- **Owner finding:** `becomuna_api_runtime` is `INHERIT` on primary but `NOINHERIT` in every tested environment. It was not changed.

## Remaining work

- The CI jobs `verify` and `browser-regression` are recorded on the pull request.
- 0107 is **not** applied to primary; that needs separate owner authorization.
- Limitation: authoring from a brief (`revisions/from-brief`) still compiles only v1 candidate contracts. v2 sites are authored through the generic revision route.
- Owner decision: `ALTER ROLE becomuna_api_runtime NOINHERIT` on primary.

## References

- [PRIMARY-MIGRATION-SEQUENCE](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Development coordination](../../README.md)
