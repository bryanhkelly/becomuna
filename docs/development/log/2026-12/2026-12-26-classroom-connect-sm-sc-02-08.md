# December 26, 2026 — Classroom Connect remaining S/M browser slices and SC-02-08

WS-CLASSROOM-CONNECT. Base: main `7aa9eadb`. No migration.

## Meaningful changes

- Seed (`scripts/classroom-connect-browser-seed.sql`): backup supervision staff (facilitator), facilitator class and operation staff assignments, and a dedicated scheduled occurrence for cancel acceptance (`…065`).
- Browser regression (`scripts/web-browser-regression.mjs`): backup checks in and takes primary handoff; console runs open/pair/release with assisted response; site leader registers a device and pairs through Classroom Connect on the registered-device path; learner pairing denial and disconnect/reconnect; registrar reschedule (plan occurrence) and cancel (`…065`) on class detail; teacher attendance verification read and facilitated-sessions report smoke after finish run.
- Docs: [CLASSROOM-CONNECT](../../work/CLASSROOM-CONNECT.md) open gaps, [SCENARIO-COVERAGE-MATRIX](../../../scenarios/SCENARIO-COVERAGE-MATRIX.md) SC-02-08 partial status.

## Verification

- `npm run docs:check`
- Canonical `verify` and `browser-regression` on the integrated revision.

## Remaining work

- SC-02-07 four-session connect, COGIC exceptions, LiveKit production soak, rehearsal and in-run media in browser, external meeting launch, org/program defaults at new Class creation, and execution-brief intelligence.

## References

- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
- `scripts/web-browser-regression.mjs`
- `scripts/classroom-connect-browser-seed.sql`
