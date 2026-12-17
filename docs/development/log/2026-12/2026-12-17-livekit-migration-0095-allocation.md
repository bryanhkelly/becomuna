# LiveKit migration slot 0095 reserved

## Meaningful changes

Owner approved reserving manifest id **`0095`** for native LiveKit persistence and restricted realtime commands ([#212](https://github.com/bryanhkelly/becomuna/issues/212)) after confirming primary through `0094-organization-settings` and no competing reservation on main.

Added WS-00 closure ledger [`livekit-migration-allocation.md`](../../../../packages/database/schema/closure/livekit-migration-allocation.md), a pending-allocation row in [`PRIMARY-MIGRATION-SEQUENCE.md`](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md), and a cross-reference in the LiveKit foundation log.

## Verification

- `packages/database/schema/migrations/manifest.json` latest entry: `0094-organization-settings`.
- No `0095-*` forward, wrapper, or manifest row in the repository.
- GitHub search found no competing `0095` migration reservation in open issues or pull requests at reservation time.

## Remaining work

Integrate forward SQL, compile the logical model, pass disposable PostgreSQL 18 equivalence, then register `0095` in `manifest.json`. Primary apply remains separately authorized. Native media or other parallel streams should use `0096+` unless they renegotiate with the #212 owner.

## References

[#212](https://github.com/bryanhkelly/becomuna/issues/212), [LiveKit foundation log](2026-12-16-realtime-livekit-foundation.md), [PR #237](https://github.com/bryanhkelly/becomuna/pull/237).

- Superseded December 17: `0095` went to the authored `0095-calendar-event-child` migration and this reservation moved to `0097` (`0096` went to `0096-institutional-administration`). See `packages/database/schema/closure/livekit-migration-allocation.md`.
