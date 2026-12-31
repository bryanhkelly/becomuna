# How people get into a program

One registration policy for each offered program, held by the database whichever way someone comes in, and invitations by name and email. Migration `0314-registration-policies`, not applied to primary.

## Meaningful changes

- **One choice, with a history.** Open registration, admission required, approval required or invitation only, chosen when offering a program in Program Studio or later under How people join. Credit or noncredit no longer decides it. Admission in Program Studio now offers a noncredit program too.
- **One judge.** `program_entry_refusal` decides for every path that ends in an enrollment or a seat: joining a class, a seat hold and its confirmation, the waitlist, a waitlist seat claimed or offered, a class moved to, a purchase, an admitted learner placed by staff and a direct placement. A scenario refuses a new function that enrolls without it.
- **Nothing changes until someone chooses.** No row is written for existing programs. Without a choice, credit asks for an accepted offer and other programs follow the audience of each class, as before.
- **Invitations.** One person or up to 200, a last day, a message, an email with a private link, sending again, withdrawing, declining without an account, accepting with the invited address for oneself or one's child, and who accepted.
- **Placement by staff.** Staff who place someone the policy keeps out write why, and the audit record keeps the reason with the policy.
- **Websites.** Each offering in the public contract carries `entry`: the policy, what a visitor does next, its label and dates. The renderer in use ignores it. A program by invitation is not listed.
- **Hosted pages.** Search, inquiry and schedule abilities can come from what a page holds, given by the renderer. Until it does, `page.intent` decides as before.

## Order of release

`0314` adds two tables and functions and replaces functions; it changes no existing row. It is `releaseFirst`: the API goes first, then the migration.

## Verification

- `registration_policies.sql` covers every policy on every path, the default, the history, people already in or in line, limits, another organization and the restricted role.
- `registration-policies.test.ts` runs each operation through the API with an accepted and a refused request.
- In Chromium at 1440 and 390 pixels, against the production web build and a disposable database: staff choose invitation only and invite three people; one opens the emailed link, creates an account, accepts and registers; another declines; the wrong account is refused; the public page says that the program is by invitation; staff see the answers and withdraw one. No page error and no sideways scrolling.
- Passed: the whole lint, typecheck, `db:verify`, `db:apply`, all scenarios, `migrations:check`, `architecture:check`, `features:check`, `brentwood:check`, `brentwood:pages`, `brentwood:audit`, web, API and SDK unit tests, the web build, `release:bundle` and the integration files for programs, admission, accounts, families, deadlines and launch.
- `docs:check` reports one error: `STATE.json` still names 0314 as the next id, which the coordinator updates.
- Not run: the whole integration suite and the browser suite.

## Remaining work

- The browser suite has no journey for an invitation. One label it reads changed from "Direct registration" to "Open registration".
- Staff are not notified when someone accepts; they see it under How people join.
- A sponsored cohort has no policy of its own.
- The Brentwood discovery page shows admission only for credit. Noncredit programs that ask for an offer use the class registration page until it changes.
- Staff give the reason for a placement under How people join; the Enrollments page has no field for it.
- `website-templates` must read `entry` and say what each page can do.

## References

- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
