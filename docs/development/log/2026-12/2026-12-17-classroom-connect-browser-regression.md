# Classroom Connect browser regression slice

## Meaningful changes

Extended `scripts/web-browser-regression.mjs` with scheduled-session activity plan sync, facilitated-session pairing and activity release (teacher), and personal-device join plus reflection response (learner-harbor) on the production web build against the canonical disposable migration database.

Added `packages/database/schema/fixtures/classroom_connect_browser.sql` on top of the existing study-groups and session-attendance fixtures: facilitated class, adopted reflection activity, session plan row, room reservation, supervision duty, site device policy, and an already-open delivery run.

## Verification

Local: `npm run docs:check` after doc updates. Full `browser-regression` CI job is the acceptance gate for this slice.

## Remaining work

Browser coverage for supervision presence, classroom display, activity release/poll response, rehearsal media download, and scheduled-session plan sync UI. Independent primary apply for 0092–0094 remains separately authorized.

## References

[CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md), fixture `classroom_connect_browser.sql`.
