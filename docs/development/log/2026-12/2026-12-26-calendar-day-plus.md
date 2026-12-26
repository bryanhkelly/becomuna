# Calendar day plus

## Meaningful changes

- The calendar passes today's date to Brentwood `CalendarPage`, so a month day before today does not offer the add control.
- The web app pins a local pack of Brentwood `8011be880f2882c8ba4814cc5aa5e0ec02c6f4a3`, which shows a blue plus when a month day is hovered and opens a new appointment for that day at 9:00. SHA-256 `3f9b8895aec12b995cb8eb6f8dc51d160d5e75932b6ab26aca01f206e01c28eb`. `ciRunId` is null.
- Promoting this pin to main stays with the integration coordinator.

## Verification

- `npm ci`, `brentwood:check`, `brentwood:test`, `brentwood:pages`, `brentwood:audit`, `docs:check`, `docs:test`, SDK preparation and the web typecheck passed.
- Brentwood Storybook showed the blue plus on hover and opened New appointment for December 15, 2026, 9:00–10:00 AM.
- The authenticated Becomuna calendar was not run here: this environment has no database or signed-in session.

## Remaining work

- Coordinator acceptance of the Brentwood pin.
- Canonical `verify` and `browser-regression` on the Becomuna revision that adopts it.
- The authenticated calendar hover and create path still need a browser pass against the running app.

## References

- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
- Brentwood pull request for the month-day plus
