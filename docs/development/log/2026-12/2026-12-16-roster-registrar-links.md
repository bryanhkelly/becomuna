# Roster and registrar person links

## Meaningful changes

WS-PRODUCT-COHESION at `55537d4a0a84b3a288917bf4e539aa624de8cd93`. Each class roster learner now links to that class curriculum, official attendance for that learner, the existing class support page, and issued transcripts for that learner. Each academic student links to attendance and issued transcripts. Attendance, site session attendance, and the registrar transcript and student tables narrow the collection the API already returned when the address includes `learnerId`. Registrar placements still have no person id, and academic students have no class id, so those rows do not gain a class support or curriculum link.

No migration and no new API.

## Verification

`apps/web` typecheck passed. `tsx --test` passed `tests/person-record-links.test.ts` and `tests/class-roster-panel.test.tsx`. Canonical CI on main `9dbe419b6fdf06678167c04f750297bba9dbb554` was cancelled at the same moment the matching tree `c31c44a8a1d7074d042fbbe88f5d5f142486b772` was already running as the pull request verify workflow.

## Remaining work

Both canonical CI jobs still need a completed result for that main revision. A later slice can connect registrar placements once the enrollment read includes a person id.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
