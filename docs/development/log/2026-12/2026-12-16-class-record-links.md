# Class roster and schedule open existing records

## Meaningful changes

WS-PRODUCT-COHESION at `1a3daf9e5ea0708f180a777182a1e2e5374c3edc`. The administrative class roster now links each learner to attendance and issued records. A teaching workspace also opens class curriculum. An instructional workspace also opens class support and each scheduled session. The occurrence id stays visible for reschedule and cancellation. Daily attendance still has no class id. Registrar placements still have no person id.

No migration and no new API. The class page keeps its record layout and `DirectoryTable`.

## Verification

`@becomuna/web` typecheck passed. `tsx --test` passed `tests/person-record-links.test.ts`, including `classRosterRecordLinks`. `npm run docs:check` passed. The disposable browser regression does not open the administrative class roster.

## Remaining work

Both canonical CI jobs still need to pass on this revision. A later slice can connect registrar placements once the enrollment read includes a person id.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
