# Primary safety staff messages migration 0241

## Meaningful changes

The product owner expressly authorized production application: “Yes — apply 0241 and verify”. Exact registered revision `66592540eb295cc94e52d4f4a705750d089188c3` passed verify and browser-regression (runs 52425893459 and 52435627646). Render independently reported it live at 2026-12-29 03:05:46 UTC before applying the release-first migration.

Primary `becomuna_v1` on `br-quiet-surf-bedh51zp` advanced from 0240 to 0241 at **2026-12-29 03:24:00.679 UTC**, December 28 19:24 PST. The frozen artifact replaces the existing private staff projection. No production user, academic or message data was edited.

## Verification

- The exact authored artifact was previously rehearsed on the production-derived temporary Neon branch `br-autumn-heart-benjaujm` (241 rows), and checked again before primary application. The guarded transaction took the runner-equivalent advisory lock 847300, required the exact 0240 predecessor and 240 rows, checked the SHA-256 of the exact remote artifact, verified the old function had not drifted, executed the frozen function definition, checked the resulting function and permissions, and inserted the migration ledger row. The usual direct runner transport was unavailable; the same Neon transaction transport as 0240 was used.
- Primary independent readback returned 241 rows and the exact model SHA-256 `39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3` and artifact SHA-256 `d0f864cc5219447481e38e1728ecc622dc30c740955ac0464376e0d1329da41f`.
- The resulting catalog definition fingerprint was identical to the rehearsed clone (`160dd84ae9747f4cfd9221634774a30ae273be880093a3a277ec88b78914eb39`); neither `becomuna_app` nor PUBLIC may execute the private helper. Restricted cross-organization and staff-role scenario passed in CI. No production test accounts or messages were created.

## Remaining work

- Authenticated production Messages workflow remains separate from the ledger, ACL and isolated functional scenario evidence.
- 0242 remains reserved and unregistered; no 0242 or later migration applied.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Frozen artifact](../../../../packages/database/schema/forward/0241-safety-staff-messages.sql)
- [Exact main CI](https://github.com/bryanhkelly/becomuna/actions/runs/52435627646)
- [Registration](2026-12-28-safety-staff-messages-registration.md)
