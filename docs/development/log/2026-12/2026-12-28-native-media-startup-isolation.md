# Isolate optional native media startup failures

## Meaningful changes

- Retain the strict LiveKit URL, credentials, tenant/provider binding and recording-storage validation. A failure disables native media instead of aborting the entire API startup; public readiness reports the optional dependency as unavailable without exposing secrets, while database and native identity remain the readiness boundary.
- If explicitly enabled receipt/enforcement worker initialization fails, do not allow new native media joins or accept provider callbacks. Log only the relevant configuration area, never the exception or credential values.
- Base revision: `f52878b597b2a036d0dfb7121accb63664877cb9`.

## Verification

Focused API typecheck and 15 health, configuration and signed-webhook tests passed. Tests cover invalid transport configuration, a missing explicitly requested worker target, valid media configuration with receipts disabled, readiness and refusal of callbacks. Full local suites omitted as directed; canonical CI and exact release evidence are still required.

## Remaining work

Verify the exact revision through both canonical CI jobs and Render deployment. Correct hosted LiveKit configuration separately before re-enabling provider access; this does not claim an accepted hosted video join. No migration, provider credential or production configuration changed by this code slice.

## References

- [API app](../../../../apps/api/src/app.ts)
- [Health tests](../../../../apps/api/tests/health.test.ts)
- [LiveKit validation](../../../../apps/api/src/foundation/livekit.ts)
