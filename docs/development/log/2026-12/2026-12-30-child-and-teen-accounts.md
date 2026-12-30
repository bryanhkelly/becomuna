# Child and teen accounts

Date: 2026-12-30. Product-owner directed: ask for a birthday, have a child under 13 add a parent's email, let someone 13 to 17 have their own account with a parent approving each program, and "turn it on". Base revision `315f48d5`.

## Meaningful changes

- **Sign-up** asks for a birthday first and does not hint at an age. An adult continues as before. Someone 13 to 17 also gives a parent's email. A child under 13 gives only a first name and a parent's email; the parent is emailed.
- **My Family** shows a parent the children and teenagers who named their confirmed email, to approve or decline; the programs those teenagers want to join; and each child's username and password, which the parent sets, replaces or turns off.
- **Joining a program**: someone under 18 who applies or registers themself first asks their parent. The database refuses the application or enrollment until the parent approves. A parent or staff member acting for them is not affected.
- **Sign-in** takes a child's username in place of an email.
- **Limits for a declared minor**: no change of birth date, no purchases, no site of their own and no role other than learner.
- Migration `0250-child-and-teen-accounts` is release first. Brentwood `76e98164` adds the birthday and ask-a-parent steps, the parent's email field and the username label, and keeps the calendar's per-day add button off phones.
- The public privacy notice and terms describe this.

## Verification

- `minor-accounts.test.ts` runs the whole journey through the API: refusals by age, one email per request, a stranger who sees and decides nothing, approval and refusal, the child's sign-in, reset and closing, and a teenager who applies only after approval.
- `minor-accounts-browser-journey.mjs` runs it in the production build with email written to a local file, at 390 and 1440 pixels, with no blocking accessibility problem.
- `sign-up-age.test.ts` covers the birthdays on each boundary.
- The operation evidence check now takes a 422 as the refused request of a command that needs no sign-in, because such a command has nobody to refuse. `requestChildAccount` is one.

## Limitations

- Between the API release and the migration, account sign-up and My Family's requests answer with an error. Registration by adults is unaffected.
- An emailed approval shows control of an address. Stronger proof that the person is a parent can be added at the parent's decision; whether the law of a given place requires it needs legal advice.
- A teenager cannot correct a mistyped parent's email from their own account yet.
- Only a birth date the person or their parent gave makes someone a minor here. A learner a school added keeps the school's own rules.

## Remaining work

- Apply `0250` to primary after `0249-alerts-name-the-sender`, with the product owner's authorization, once its API release is live.

## References

- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
- [Families start on their own](2026-12-28-family-self-service.md)
