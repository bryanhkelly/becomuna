# Calendar day plus

## Meaningful changes

- The calendar passes today's date to Brentwood `CalendarPage`, so a month day before today does not offer the add control.
- The web app pins a local pack of Brentwood `c60a2853795a1b05fb843c716bfd330c7940f11f`, which shows a blue plus when a month day is hovered and opens a new appointment for that day at 9:00. That revision keeps the date and the plus on one row with `Inline`. SHA-256 `b75c9820b9fe01d88f418cee455f06d3d8de455dfb8a8f01fb618249053f85c1`. `ciRunId` is null.
- Promoting this pin to main stays with the integration coordinator.

## Verification

- `npm ci`, `brentwood:check`, `brentwood:test`, `brentwood:pages`, `brentwood:audit`, `docs:check`, `docs:test`, SDK preparation and the web typecheck passed after the pin moved to `c60a2853`.
- Brentwood Storybook showed the blue plus on hover and opened New appointment for December 15, 2026, 9:00–10:00 AM.
- The authenticated Becomuna calendar was not run here: this environment has no database or signed-in session.

## Remaining work

- Coordinator acceptance of the Brentwood pin.
- Canonical `verify` and `browser-regression` on the Becomuna revision that adopts it.
- The authenticated calendar hover and create path still need a browser pass against the running app.

## References

- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
- Brentwood pull request for the month-day plus
