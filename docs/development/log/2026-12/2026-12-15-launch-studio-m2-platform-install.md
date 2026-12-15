# Launch Studio M2 — platform-gated template release install

## Revision

`cursor/launch-studio-m2-m3-completion-a00f` on main `d2f7971e`.

## Meaningful changes

- Corrected forward migration **0076** before primary apply: `ws06_register_installed_template_pack` now requires `install_website_template_release` (granted to `platform_operator` in the same migration) instead of `require_manager(organization)`.
- Platform audit events use the Becomuna Platform `entity_refs` scope (foundation disposable fallback when that org is absent).
- Recovered PR #166 install implementation on a **platform** route: `POST /api/v1/platform/website-template-releases`, with `validateTemplateReleasePayload` proving full manifest membership server-side.
- Preserved manifest entries **0077** and **0078** unchanged; updated only 0076 artifact checksum in `manifest.json`.

## Verification

- `python3 packages/database/schema/compile_schema.py --check`
- `apps/api/tests/foundation.test.ts` (frozen migration digests)
- Disposable: `apps/api/tests/integration/website-template-install.test.ts` (platform success, denial without platform grant)
- Contract inventory disposition for `installWebsiteTemplateRelease`
- `npm run contracts:generate` and `npm run sdk:generate` (on integration branch)

## Limitations

- Primary `becomuna_v1` not advanced past **0075**; 0076–0078 remain repository-verified only until owner-authorized apply.
- M3 Scenario A disposable journey (`launch-studio-scenario-a` integration) in progress on the same branch.
- PR #166 to be closed after merge of this branch.
