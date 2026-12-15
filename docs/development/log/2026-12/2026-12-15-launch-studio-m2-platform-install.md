# Launch Studio M2 — platform-gated template release install

## Revision

`cursor/launch-studio-m2-m3-completion-a00f` on main `d2f7971e`.

## Meaningful changes

- Corrected forward migration **0076** before primary apply: `ws06_register_installed_template_pack` now requires `install_website_template_release` (granted to `platform_operator` in the same migration) instead of `require_manager(organization)`.
- Platform audit events use the Becomuna Platform `entity_refs` scope (foundation disposable fallback when that org is absent).
- Recovered PR #166 install implementation on a **platform** route: `POST /api/v1/platform/website-template-releases`, with `validateTemplateReleasePayload` proving full manifest membership server-side.
- Preserved forward artifacts **0077** and **0078** unchanged; updated 0076 artifact checksum in `manifest.json` and the **0077** migration wrapper ledger pin for the corrected 0076 history row.

## Verification

- `python3 packages/database/schema/compile_schema.py --check`
- `apps/api/tests/foundation.test.ts` (frozen migration digests)
- Disposable: `website-template-install.test.ts` against pinned `releases/candidate-portfolio-v0.1.0` (platform success, denial without platform grant)
- Contract inventory disposition for `installWebsiteTemplateRelease`
- `npm run contracts:generate` and `npm run sdk:generate` (on integration branch)

## Remaining work

- Merge [#174](https://github.com/bryanhkelly/becomuna/pull/174); close superseded [#166](https://github.com/bryanhkelly/becomuna/pull/166).
- M3 browser and multi-institution Scenario A gates per [MILESTONES.md](../../intake/launch-studio/MILESTONES.md); see `2026-12-15-launch-studio-m3-scenario-a.md`.
- Primary `becomuna_v1` not advanced past **0075** until owner-authorized apply of 0076–0078.

## References

- [PR #174](https://github.com/bryanhkelly/becomuna/pull/174) M2 platform install
- [PR #166](https://github.com/bryanhkelly/becomuna/pull/166) superseded org-scoped install
- Forward migration `0076-website-template-release-install.sql`
