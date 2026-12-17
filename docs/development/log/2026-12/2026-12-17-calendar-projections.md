# Workspace and account calendars name different facts

## Meaningful changes

Implementation `a185b3630974e9753772e2c30a6007714077d834`, continuing the personal-calendar labels. The workspace screen at `/calendar` is titled Workspace calendar. It reads learning, teaching, conferences, supervision, and facilitation for the selected workspace. Its type filter lists only those sources, and each row uses a source label. It no longer says the list is room schedules or "your calendar."

My Calendar stays the account read: class sessions, community events, and personal appointments. Each screen states the facts that stay on the other screen and links there when that screen is available. The two reads are not combined. No migration and no new API.

## Verification

`@becomuna/web` typecheck and `npm test -w @becomuna/web` cover the projection wording and source labels. `npm run docs:check` covers this entry. Authenticated browser coverage of the two screens is not in the disposable browser regression.

## Remaining work

Both canonical CI jobs still need to pass on this revision. Putting conferences and supervision on the account read needs a migration allocation. Room exclusion and the scalar calendar-child reads stay outside this slice. Public schedules stay unconfirmed.

## References

- [Universal account participation](../../../application/UNIVERSAL-ACCOUNT-PARTICIPATION.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Development coordination](../../README.md)
