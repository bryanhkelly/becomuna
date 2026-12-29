# Primary migration 0242: roles, study group permission and password upgrades

Date: 2026-12-29. Issues #70 and #93.

## Meaningful changes

- The product owner authorized it: "yes to both, close #34 and apply 0242 once live". Revision `59c8688eb559e3a27383d8f1693c41e1e4c7ddfa` passed `verify` and `browser-regression`, and the API reported it live before anything was applied.
- Primary `becomuna_v1` (branch `br-quiet-surf-bedh51zp`) went from 0241 to `0242-password-upgrade-group-policy-and-roles` at **2026-12-29 06:09:24 UTC**.
- One transaction took advisory lock 847300, refused any text whose SHA-256 was not the frozen artifact's, required the exact 0241 row as the last of 241, ran the artifact and wrote the ledger row. The Neon SQL connection was used, as for 0240 and 0241.

## Verification

- 242 rows; model `39148afc5fbfd9ec8978abf91dc05ed87014f9045b39ae4fdd701c76b8cb82e3`, schema `10ed9018e3112224753785db739f82ab36bc3edbf5b41e7575d2cf2c61ea4a8b`.
- The bodies of the five functions equal the repository's. `becomuna_app` may run the two new commands and `assign_role`, and not `staff_role` or the trigger function. PUBLIC may run none. The study group trigger is enabled.
- Teachers gained `manage_delivery`. Registrars gained `write_conference`, `write_attendance`, `read_attendance`, `issue_academic_record` and `read_academic_record`. The other roles were already complete. The 22 current role assignments are unchanged.
- The API reported ready afterwards.

## Remaining work

- No signed-in check was made on production: there were no study groups there, and no accounts or records were created to test with.
- The finance role is created when a manager first gives it.

## References

- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [What changed and why](2026-12-28-roles-study-group-permission-and-password-upgrades.md)
