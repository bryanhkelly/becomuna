# Primary message inbox migration 0240

## Meaningful changes

The product owner explicitly authorized application of registered migration `0240-message-inbox` to production: “Yes — apply 0240 to production and verify.” Render independently reported exact main `8b33b3b9fbe5376696ddd2282cb4404745040884` live after 2026-12-29 00:22 UTC. GitHub run 52412518827 passed verify and browser-regression on that revision.

Primary `becomuna_v1` on `br-quiet-surf-bedh51zp` advanced from 0239 to 0240 at **2026-12-29 01:24:56.583 UTC**, December 28 at 17:24 PST. Only the frozen, already registered artifact was applied.

## Verification

- Rehearsed the identical 20 authored statements on a temporary production-derived Neon branch (`br-autumn-heart-benjaujm`) with the canonical predecessor and server-side SHA-256 guard, advisory transaction lock 847300 and ledger insertion. The clone independently returned 240 records, six authorized public-facing functions, two private helpers, and no direct app/public table grants. A restricted fake session was refused with SQLSTATE 42501. The clone is configured to expire 2026-12-29 07:23 UTC.
- The exact same guarded transaction then succeeded on primary. Independent ledger readback confirms 240 rows and the two most recent entries match the manifest. Model SHA-256: `39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3`. Artifact SHA-256: `6fb2b0f9fd1226c21dacfb0b796dfddd265fffa12a79b8d74f2fba1ad3e4447a`.
- Primary catalog independently confirms all eight security-definer functions, execute for the six exposed app commands only, no public execute, and no direct app SELECT/INSERT or PUBLIC SELECT on communication_thread_marks. No synthetic users, conversations or marks were created on primary.
- The direct CLI/runner transport was unavailable in this executor. As documented in earlier primary migration evidence, the Neon connector ran the exact frozen artifact in one transaction with the runner's advisory lock equivalent, predecessor guard, digest check and ledger insert. No schema or migration file was modified.

## Remaining work

- Authenticated deployed Messages UI and download/official-record acceptance remain separate from database catalog evidence; no real user conversations were opened in production.
- Follow the reserved sequence: 0241 safety staff messages, then 0242 password upgrade/group policy/roles, then the next allocated graduation confirmation correction. No later migration was applied.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Frozen migration](../../../../packages/database/schema/forward/0240-message-inbox.sql)
- [Verified API release](https://github.com/bryanhkelly/becomuna/actions/runs/52412518827)
