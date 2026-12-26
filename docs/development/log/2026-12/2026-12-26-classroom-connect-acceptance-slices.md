# December 26, 2026 — Classroom Connect acceptance slices (no schema fixtures)

WS-CLASSROOM-CONNECT. Base: main `2875d7a7`. No migration.

## Meaningful changes

- Moved disposable browser seed from `packages/database/schema/fixtures/classroom_connect_browser.sql` to `scripts/classroom-connect-browser-seed.mjs` and `scripts/classroom-connect-browser-seed.sql`. Duty check-in and run open are no longer pre-seeded; the browser regression exercises them.
- Browser regression: primary duty check-in, open run, optional poll release, learner response, teacher close activity and finish run after learner join; site leader registers a classroom device on site settings.
- API: `sessionSupervision.supervisionRequired` is true when the session has a supervision block, not only when delivery mode is facilitated.
- Supervision console: when release collectors are empty, staff see guidance to use Student Services for custody holds and authorizations.

## Verification

- `npm run docs:check` and targeted lint on changed API and web files.
- Canonical `verify` and `browser-regression` on the integrated revision.

## Remaining work

- Follow-on slice [2026-12-26-classroom-connect-sm-sc-02-08.md](./2026-12-26-classroom-connect-sm-sc-02-08.md) adds handoff, registered-device pairing, assisted response, pairing denial, disconnect/reconnect, and SC-02-08 reschedule/cancel in browser regression.

## References

- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
- `scripts/web-browser-regression.mjs`
- `scripts/classroom-connect-browser-seed.mjs`
