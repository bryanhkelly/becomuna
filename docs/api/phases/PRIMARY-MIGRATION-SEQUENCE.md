# Prepared primary migration sequence

Primary `becomuna_v1` (`br-quiet-surf-bedh51zp`) is still through `0009-programs-permissions`. This file is the verified forward sequence for a later authorized apply. It is not authorization to apply it.

Apply with the existing runner only, on an explicit owner instruction, with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1` and `MIGRATION_DATABASE_URL` pointed at primary. Do not edit an artifact after it is recorded. Isolated branch `br-odd-paper-bezg6tnb` already has `0010` through `0018`.

| Order | Version                          | Forward artifact SHA-256                                           |
| ----- | -------------------------------- | ------------------------------------------------------------------ |
| 10    | `0010-commerce`                  | `6d8e3d1840a5` prefix; full value is the manifest `schemaSha256`   |
| 11    | `0011-ws04-learning`             | `70db9b97dc192df65a88ac3658c0558d81e0b861fac1b00082f0ee14fd7a4327` |
| 12    | `0012-communications`            | `597141fa7a7c048eb6fc2dcd2c0ff31df93f75399deaaea54b241e520069f041` |
| 13    | `0013-ws05-conference-lifecycle` | manifest `schemaSha256`                                            |
| 14    | `0014-instruction-delivery`      | `68eb760a7f516a9da1c996e06d4d6b98ae0013bd1486cf26c39c8dd356833d5a` |
| 15    | `0015-ws06-launch`               | `48f9fab1cd670ceb4a34231e01e12aecee246b639acd20fb91f2193389df1204` |
| 16    | `0016-phase02-closure`           | `656d351b41d1118d0991dac64750d6307c62339a6c4b497af21f43f057a3ee83` |
| 17    | `0017-claim-consent-bind`        | `6a582266c5fbb24abb00729e5bdc2f19158e6b078dfa50d9e7e90bd160f5d1b4` |
| 18    | `0018-integrity-closure`         | `ce1017fcb80d245d05ddb2fc005b615568007dcfe17e4c754b811b89cd3d1ad4` |

The manifest in `packages/database/schema/migrations/manifest.json` is authoritative for every checksum, including `0010` and `0013`. The runner refuses a mismatch. The next unused id after this sequence is `0019`.

Prior documents called the `0010`–`0017` deferral owner-approved. This pass does not treat that wording as a new authorization to mutate primary, and it does not apply `0018` there.
