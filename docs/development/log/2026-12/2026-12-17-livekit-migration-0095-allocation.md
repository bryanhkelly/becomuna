# LiveKit migration slot 0095 reserved

Date: December 17, 2026 (Pacific).

## Request

Owner confirmed production primary through `0094-organization-settings`. Native media work passed isolated PostgreSQL 18 testing but remains unnumbered until WS-00 allocation. Owner approved reserving the next manifest id **`0095`** for LiveKit ([#212](https://github.com/bryanhkelly/becomuna/issues/212)) when no competing reservation exists.

## Verification

- `packages/database/schema/migrations/manifest.json` latest entry: `0094-organization-settings`.
- No `0095-*` forward, wrapper, or manifest row in the repository.
- GitHub search found no competing `0095` migration reservation in open issues/PRs.

## Record

- [`packages/database/schema/closure/livekit-migration-allocation.md`](../../../packages/database/schema/closure/livekit-migration-allocation.md)
- [`docs/api/phases/PRIMARY-MIGRATION-SEQUENCE.md`](../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md) pending allocation table

## Limitations

Reservation is coordination only. Registering `0095` in `manifest.json` still requires integrated forward SQL, model compile, and disposable equivalence. Primary apply requires separate authorization. Native media or other streams must use `0096+` unless they explicitly renegotiate this reservation with the #212 owner.