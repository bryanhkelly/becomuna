# Release five: time zones, curriculum refunds and admission to the first class

Migrations 0289 to 0291 and their application code, integrated on one revision. The slices have their own entries; this one records the integration.

## Meaningful changes

- **Checksums.** Renumbering had rewritten the model checksum that the manifest holds for `0288-program-pathways`, which is already applied to primary. It is back to the applied value, and the guards of 0289 to 0291 follow it. `migrations:check` had not reported it.
- **Create curriculum.** Its files belong to a school or program. In a workspace without one, the page showed closed upload fields and "Choose a workspace first", after a workspace had been chosen. It now says that a school or program is missing and what to do.
- **Unit test.** `a recoverable form comes back after its tab closed` read the device draft as soon as "Changes saved." appeared, while the draft goes in an effect that may run just after. It now waits for the draft to be gone. The failure appeared in two full runs and in none of 40 repeated runs of its file, so this cause comes from reading the code.

## Verification

- On `5882e081d`: the API integration suite (154 tests), the browser suite (10 personas, 61 destinations, 224 checks), the remaining CI steps, 507 API unit tests, static checks, typecheck and lint passed. One web unit file was killed for lack of memory in the first run; the whole web suite (796 tests) passed when run again.
- 0289 (08:12:52 UTC) and 0290 (08:21:39 UTC) were applied to primary after that and read back: 290 rows, checksums as in the manifest. No existing row changed. Only documentation changed after the tested revision.

## Remaining work

- `migrations:check` should refuse a manifest entry that differs from the one already applied to primary.
- 0291 is release first: it goes to primary after its API release is live.

## References

- [Institution time zones](2026-12-31-institution-time-zones.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
