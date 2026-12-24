# Attendance site-local date regression

## Meaningful changes

- Calculate the API integration scenario's attendance date from the physical presence's supervision block, space and site time zone, consistent with migration 0178. The prior session-local cast could select the next UTC date for late-afternoon or evening local arrivals.
- Reject evidence submitted against the preceding local date and assert that the rejected command creates no attendance row. Retain the existing successful recording, correction, replay, stale-correction and persisted-history assertions.
- No production application or migration changes are required; the existing deterministic database scenario covers the UTC/local midnight boundary.

## Verification

- Source baseline: `ad9840602ac404be31a98c61919ddf4b626a17f2`.
- Prior failing authenticated API integration: [run 51479761661](https://github.com/bryanhkelly/becomuna/actions/runs/51479761661), attendance presence evidence mismatch.
- Corrected test passes the repository Prettier formatting check; canonical `verify` and `browser-regression` are required on the proposed revision before integration.

## Remaining work

- Confirm both canonical checks on the exact revision, fast-forward main, and confirm the production API and web deployment revision. No migration is required for this test-only repair.

## References

- `apps/api/tests/integration/reference-workflows.test.ts`
- `packages/database/schema/scenarios/review_recording_attendance.sql`
- Migration 0178 (site-local attendance evidence).
