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

- Between the API release and the migration, a few minutes, account sign-up and My Family's requests answered with an error.
- An emailed approval shows control of an address. Stronger proof that the person is a parent can be added at the parent's decision; whether the law of a given place requires it needs legal advice.
- Only a birth date the person or their parent gave makes someone a minor here. A learner a school added keeps the school's own rules.

## Primary

`0250-child-and-teen-accounts` was applied to primary `becomuna_v1` at 2026-12-30 04:12:52 UTC, after `0249-alerts-name-the-sender` and with API release `dc2bacd0` live, as the product owner authorized ("Yes yes"). The artifact checksum was verified in the same transaction. The ledger read back 250 rows (model `87a430c76fd5c28d148096b5ce9fa6452571fd4777ed34af60f1728ade31a540`, schema `94e444f4b409ac5195b7eaca97df3f1c438a41db794e4e5a88b54cba676b8ae2`), the eight triggers exist, and the application role cannot read either table. The live API reports ready, refuses the new reads without a sign-in and refuses a sign-up by someone under 13.

## Remaining work

- None in this slice. Whether a parent needs stronger proof than an email is the product owner's decision, with legal advice.

## References

- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
- [Correcting a parent's email](2026-12-30-parent-email-and-full-name-search.md)
- [Families start on their own](2026-12-28-family-self-service.md)
