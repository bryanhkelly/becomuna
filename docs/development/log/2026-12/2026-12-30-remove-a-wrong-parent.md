# Removing a wrong parent

Date: 2026-12-30. Product-owner directed: "yes, fix the wrong parent gap in main". Stacked on `0256-notification-follow-through`.

## Meaningful changes

- **Teenager**: Account settings, and any program they ask to join, name the parent or guardian acting for them. Until a school confirms that person, the teenager can remove them and ask someone else. A child whose sign-in the parent set up cannot.
- **School**: "Guardians to confirm" can remove a guardian instead of confirming them. On a person's record, staff who may confirm a guardian may also remove one a colleague at their school confirmed. Health, custody and support access still need the site leader.
- **What a removal undoes**: programs that person approved wait for a new approval, and a username and password they set for the child stop working. Applications and enrollments already made stay, for the school to decide.
- **Asking again**: a teenager whose parent was removed, or ended the link themselves, can name a parent again. Before, a link that ended left them unable to.
- Migration `0257-end-wrong-parent-link` is release first. It adds three functions, replaces seven, and lets a learner have a new declared guardian after the earlier link ended.

## Verification

- `minor-accounts.test.ts`: a stranger approves a teenager and a program; the teenager removes them, the program waits again, and the stranger's old answer gives nothing back. Another organization and a school the teenager has not applied to are refused. The school removes an unconfirmed parent; the same parent is linked again and listed once; after confirmation the teenager is refused; removing a child's parent ends the child's sign-in.
- `family-self-service.test.ts`: a site leader removes a guardian a registrar confirmed; the guardian and another organization are refused.
- `minor-accounts-browser-journey.mjs` runs the teenager's removal in the production build at 390 and 1440 pixels.
- Ending a guardian's authority now has a refused request in the integration tests, so it left the operation evidence gaps.

## Limitations

- Between the API release and the migration, a few minutes, the "Guardians to confirm" list answers with an error and the teenager's parent is not shown.
- A teenager can remove a real parent whom no school has confirmed. They then need another parent's approval to join a program.
- The removed person is not told. The child or teenager no longer appears in their family.

## Remaining work

- Apply `0257-end-wrong-parent-link` to primary once its API release is live and the earlier migrations are in. The product owner authorized this ("Yes and yes").

## References

- [Correcting a parent's email](2026-12-30-parent-email-and-full-name-search.md)
- [Child and teen accounts](2026-12-30-child-and-teen-accounts.md)
- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
