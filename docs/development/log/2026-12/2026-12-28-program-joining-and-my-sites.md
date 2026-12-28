# Any adult starts an account and joins a program from its page

Date: 2026-12-28. Product-owner directed: the "Learner accounts and site relationships" handoff (branch `claude/peaceful-bohr-fcyvkr`, documents only, not merged). Capabilities `CAP-002`, `CAP-005`.

Status: **implemented and verified on a disposable database. `0228-program-joining-and-my-sites` is on primary since 2026-12-28 05:58 UTC. The product owner directed the merge to main without waiting for CI. Both CI jobs later passed on main (`839d9fa6`), and the live API has carried it since 2026-12-28.**

## Meaningful changes

- **Accounts** (`0225-family-self-service.sql`, not merged before this): the emailed-code sign-up serves any adult. `purpose` says whether they came for themself or their children. It decides which pages they are offered, never what they may read. The answer is the same whether or not the email has an account.
- **Learner pages without a role**: a person who enrolled themself had no school role, so every learner page refused them. The session now offers them those pages. Commands still check the person's real authority, which is unchanged.
- **Joining** (`0228-program-joining-and-my-sites.sql`): a live program page lists each running offering that is open to anyone, with who runs it and the sites that deliver it. **Join** opens the offering. Someone without an account creates one and comes back to it.
- **Birth date**: every program made in Program Setup checks ages, and an adult who created their own account had no way to give a birth date, so registration refused them. They now give it once, on the registration page, when a program needs it. A school receives it only with an application or enrollment and never has its own record replaced. Only an adult gives their own.
- **My sites**: a person's sites come from the programs they applied to or joined, for the sites that deliver them, not from every site of whoever runs them. Each is enrolled, waiting, on record or past. Following is separate, private and grants nothing.
- **Which sites deliver a program**: the schema had a place for this, but nothing ever wrote it. Staff of an organization with several sites now say where a program runs when they offer it (`siteIds` on `deployOffering`). With one site, that site counts without being chosen. Programs offered before this have no recorded site, so in an organization with several sites they still show as "on record" at each.
- **API**: `getMyBirthDateRequirement`, `setMyBirthDate`; `offerings` on the public program page; `relationship` on `listMyRelatedSites`.

## Verification

- `account-joining.test.ts` runs the API as `becomuna_api_runtime`: a personal account has no role and is not a family; the same account joins classes of two unrelated organizations; neither reads the other's enrollment; the birth date is required, refused for a minor, reaches only the schools joined, and cannot be changed once a school holds it; following changes nothing; a leader of one church joins another's class for themself but cannot enroll someone else. Every program, class, site and role in it is created through the API.
- `program-configuration.test.ts` covers the offerings on the public page.
- A production web build against a local API: open the public page, join, create an account, return to the offering, give a birth date, register, and see the learner pages and the site.

## Limitations

- **Reporting by delivering site is not started.** It waits for the owner's decisions on how a church is credited for a national program, accounts for minors, and when affiliation begins.
- Follow and unfollow are in account settings only. The public site and program pages need a Brentwood change first.
- Someone with no school role cannot attach a file to an assignment, because an upload needs a chosen operation. They can answer in text.
- Grading needs a manager to approve each teacher for each learner, as before. That includes people who join on their own.

## Remaining work

- Let staff record or change the sites of a program that is already offered.
- No page has been opened with a signed-in production account. See [the primary application](2026-12-28-primary-0225-0228.md).
- The handoff names `0225` for this package. `0225` is family accounts. The product owner allocates the numbers.

## References

- [Schema](../../../../packages/database/schema/forward/0228-program-joining-and-my-sites.sql)
- [Integration test](../../../../apps/api/tests/integration/account-joining.test.ts)
- [Account start page](../../../../apps/web/src/pages/account-start-page.tsx)
- [Registration page](../../../../apps/web/src/pages/registration-page.tsx)
- [Sites in account settings](../../../../apps/web/src/components/account-sites-panel.tsx)
