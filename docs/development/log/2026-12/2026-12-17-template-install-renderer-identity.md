# December 17, 2026 — 0108: template install keyed by renderer identity

The product owner allocated migration 0108 for this fix ("Allocate 0108").

## Meaningful changes

- **Problem:** 0107 replayed any published version with the same pack file digest, and the API derived version ids from that digest alone. Pack files rarely change between renderer releases, while the installed contract pins the renderer identity. So after any renderer change, reinstalling a pack either conflicted (same id, different contract) or silently returned the old, unrenderable contract, and its sites stayed failed closed.
- **Migration `0108-website-template-install-renderer-identity`** (guarded on 0107) redefines `ws06_register_installed_template_pack`:
  - A published version replays only when its pack file, `renderer` and `release` all match.
  - Installing a new version retires the template's other published `becomuna-website-pack/v2` versions, so the template list offers only renderable packs.
  - The audit event records the adapter digest and the retired version ids.
  - Release trust and permissions are unchanged.
- **API:** `apps/api/src/modules/launch/template-install.ts` derives the version id from the pack file digest plus a digest of the canonical `renderer` and `release`.
- **Records:** allocation is recorded in `PRIMARY-MIGRATION-SEQUENCE.md` and STATE.json. The next manifest id is 0109.

## Verification

- `website-template-install.test.ts` passed 4/4 on local disposable PostgreSQL 16. The new case stores a classic pack as if installed under another renderer, then reinstalls:
  - classic gets revision 2, and the old version is retired;
  - the listing shows one classic with the current contract;
  - the other packs replay, and a repeated install replays.
- `db:verify`, `db:migration-equivalence` (fresh install equals historical upgrade equals compiled catalog), `foundation:check` and API typecheck passed.

## Remaining work

- Not applied to primary; that needs separate owner authorization, with or after 0107.
- Website revisions keep their pinned template version. After a renderer upgrade, recompile them against the new version.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Template install and primary catalog](2026-12-17-template-install-and-primary-catalog.md)
