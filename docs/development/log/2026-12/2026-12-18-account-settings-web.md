# Settings manages the account itself

## Meaningful changes

Product owner directed, December 18. The Settings screens now use the account self-service API from migration 0146 (see the account self-service log entry).

- **My profile** adds personal information (first, last and preferred name, phone) and the sign-in email. A new email is confirmed with a code sent to it, after the person confirms it is them.
- **Security** adds a password change while signed in, with an option to sign out everywhere else, and two-step verification by emailed code. Sign-in asks for the code when two-step is on, with a way to send a new one.
- **Language & region** sets the regional format, time zone, date order and clock. Dates and times across the app follow it. Saving a new format re-renders the app so every date changes at once; the saved message is carried across that re-render. Becomuna's own text stays English, and the panel says so.
- **Accessibility** has reduced motion, larger text, more contrast and underlined links. They are saved to the account and set root data attributes. Brentwood `fb2def6` styles those attributes; it ships in the Brentwood build `b3ef3f8` described in the settings organization entry, and the promoted archive's provenance records this, and `ciRunId` is null.
- **Appearance** can follow the person to every device ("Use on all my devices"), which saves theme and density to the account.
- **Your data** (Privacy & data) downloads the account's data as JSON and lets the person ask for the account to be closed 30 days later, or cancel that request.

No new migration beyond 0146.

## Verification

Web typecheck, lint and tests passed, as did `npm run brentwood:check`. In Brentwood, the accessibility story tests, docs check, build and package smoke test passed. The accessibility switches now move as soon as they are pressed and return if the save fails. The browser regression saves larger text and a time zone through the API, checks the root attribute survives a reload, opens personal information and downloads the data export; it passed locally against a migrated, seeded database (10 personas, 47 destinations) and runs in CI.

## Remaining work

Closing an account only records the request: nothing is deleted yet, because the retention and deletion policy is still to be decided. Two-step verification is email only. Phone numbers are not verified. The data export caps each list at 5,000 rows and leaves out uploaded files.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Development coordination](../../README.md)
