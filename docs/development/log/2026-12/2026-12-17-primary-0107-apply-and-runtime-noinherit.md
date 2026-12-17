# December 17, 2026 — Primary application of 0107 and runtime role NOINHERIT

The product owner authorized both changes in a Claude Code cloud session ("Apply 0107 to production", then "Set role NOINHERIT"). Target: `becomuna_v1`, Neon project `bitter-shadow-86164679`, branch `br-quiet-surf-bedh51zp`, PostgreSQL 18.7.

This session applied 0107. A second session that was preparing 0107 and 0108 at the same time found 0107 already recorded and applied only 0108. It recorded the first application as a transport retry; [its log](2026-12-17-primary-0107-0108.md) is corrected.

## Meaningful changes

- **0107-website-template-trusted-install** was applied at 21:13:38 UTC.
- **`ALTER ROLE becomuna_api_runtime NOINHERIT`** was applied after 0107 and after the other session's 0108. Primary now matches every tested environment. It is removed from the open owner decisions in STATE.json.

## Verification

### 0107

- **Preflight:**
  - The 106-row ledger was an exact prefix of the manifest at main `32856f5`. The `version|model_sha256|schema_sha256` MD5 was `afae9fd274d719fe8cb7d8cef6665743` on both sides.
  - The 0107 forward artifact matched its manifest `schemaSha256` (`b7458097…`).
- **Restore point:** 21:04:52 UTC, LSN `0/12E07388`, inside Neon's six-hour point-in-time window. No snapshot was taken.
- **Execution:** the Neon connector ran one transaction in the canonical wrapper's order:
  - the 0106 guard and the duplicate guard;
  - the six statements of the frozen forward artifact;
  - the ledger insert with the manifest digests.

  The canonical runner (`npm run db:migrate`) was not used, because the session's network could not reach the Neon host over psql. The advisory lock 847300 was not taken. A dry run of the guards and the first two forward statements, ending in a forced exception, rolled back cleanly before the real run.

- **Readback:**
  - The 107-row ledger was identical to the full manifest (MD5 `ef52ae45010aebf8088fa5df276de2f3`).
  - Both functions are owned by `becomuna_dev_owner`. The register function is executable by `becomuna_app` and not by PUBLIC.
  - The trust check accepts website-templates-reference 1.16.0 (`136004ab…`, manifest `6c2c37eb…`).
  - The other session independently found both functions definition-identical to a runner-built database at 0107.

### Runtime role

- **Before the change:**
  - `becomuna_api_runtime` was `INHERIT`. Its only membership, `becomuna_app`, already had `inherit=false, set=true`, so the role-level flag did not grant `becomuna_app` privileges.
  - The API switches role explicitly (`SET LOCAL ROLE`, `apps/api/src/foundation/database.ts`).
  - No sessions were open as the runtime role.
- **After the change:**
  - `rolinherit` is false.
  - `pg_has_role(..., 'becomuna_app', 'SET')` is true, and `'USAGE'` is false, as before.
  - The direct `USAGE` on `becomuna_auth` is still present.
- **Not checked:** the live API health endpoint was not reachable from the session.

## Remaining work

- Two sessions applied migrations to primary within two minutes of each other. Only the 0107 duplicate guard kept this safe. Primary applications should go through one coordinator at a time, and the canonical runner's advisory lock (847300) should be taken whenever the runner itself is not used.
- Install the 11 renderer 1.16.0 packs on primary as a platform operator, as already listed in the [0107 and 0108 log](2026-12-17-primary-0107-0108.md).

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [0107 and 0108 log](2026-12-17-primary-0107-0108.md)
- [Template install and primary catalog](2026-12-17-template-install-and-primary-catalog.md)
