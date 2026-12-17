# Account session administration migration 0101

Date: 2026-12-17. Committed directly to main at the owner's instruction. Work record: [session activity management](2026-12-17-session-management-closeout.md).

## Meaningful changes

- Moved `schema/candidates/account-session-administration.sql` to `schema/forward/0101-account-session-administration.sql`.
- Added the guarded wrapper `schema/migrations/0101-account-session-administration.sql`. It requires the frozen `0100-commerce-provider-payments` ledger row and refuses a second run.
- Added a manifest entry with artifact checksum `b4d856e1…0986f0d`. The logical model is unchanged.
- Recompiled `schema.sql` with `compile_schema.py --write`.
- The integration tests now load only `schema.sql`.
- Number choice: 0098 (LiveKit) and 0099 (notification feed) are reserved in STATE.json, and no branch claims 0101.

## Verification

- `compile_schema.py --check` passes.
- The compiled `schema.sql` loads into a disposable PostgreSQL 16 database. All five functions are present: `list_account_sessions`, `revoke_other_account_session`, `revoke_other_account_sessions`, `record_session_activity` and `current_session_idle_state`.
- Not run: `db:migrate` against an isolated target, the migration-equivalence check, or the integration tests.

## Remaining work

- Apply to an isolated target with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`. Primary `becomuna_v1` needs separate owner authorization.
- Call `record_session_activity` from the common request transaction.
- Mount the idle warning.

## References

- [Account security settings](2026-12-17-account-security-settings.md)
- [Session idle warning candidate](2026-12-17-session-idle-warning-candidate.md)
