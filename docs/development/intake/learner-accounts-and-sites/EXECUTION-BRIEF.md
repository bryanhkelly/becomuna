# Learner accounts and site relationships: execution brief

Status: proposed, December 28, 2026. No code, migration or primary change is part of this brief.

## Product owner direction

Stated December 28, 2026:

1. Church and community organizations are the first customers.
2. Becomuna is the central account authority.
3. Learners apply to or enroll in programs. They are then affiliated with, or following, a particular site.
4. Learners can also sign up for a program across town.

## Rules derived from that direction

- A person has one Becomuna account. No site, church or organization owns it, and leaving one never closes it.
- Signing up needs no invitation, site or church, and grants no staff role or organization authority.
- Registration never asks the learner to choose a church. The program being joined determines the site.
- **Affiliated** follows from an application or enrollment at a site. It is derived from that record, not typed in, and a person may be affiliated with many sites.
- **Following** is the person's own choice, needs no enrollment, and can be ended at any time. It gives the site no access to the person's identity, contact details or learning records.
- Existing affiliations and follows never limit where a person may apply or enroll. Program rules such as age, capacity, consent and admission still apply.
- A site sees only the applications and enrollments for its own programs. Enrolling across town does not tell a learner's other sites.
- Reports credit an enrollment to the site that delivers it. They do not infer a home church from a follow or from another enrollment.

## What exists (source inspection only)

| Need                | Current source                                                                               | Gap                                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Central account     | Accounts are created by staff invitation or `completeSiteSignup`                             | No learner sign-up; site sign-up also creates an organization and an administrator role                                       |
| Public program page | `getPublicProgramPage`, `public-program-page.tsx`                                            | Says whether registration is open but offers no apply or register action                                                      |
| Apply and enroll    | `submitApplication`, `enrollInClass`, `/register/:classId`                                   | Prove for a new account with no role in the organization                                                                      |
| Open discovery      | `can_see_deployment` admits any signed-in person when an open-audience window is open        | Prove across unrelated organizations                                                                                          |
| Affiliated sites    | `listMyRelatedSites` derives sites from operation profiles and pending or active enrollments | Lists every site of the operation instead of the sites in `deployment_sites`; omits applications; drops completed enrollments |
| Following           | `listMyFavoriteSites`, `setMyFavoriteSite`; shown in account settings                        | No follow action on public site or program pages                                                                              |
| Contact sharing     | `decideMySiteContactShare`                                                                   | Keep separate from following                                                                                                  |

Organization `affiliations` connect organizations and networks. They are not learner affiliations; use distinct wording in the product.

## Slices

1. **Learner sign-up.** Request and redeem an emailed code using the site sign-up safeguards: same answer whether or not the email can sign up, expiry, attempt and rate limits. Create only the person, account, self grant, verified contact and credential. Return to the program the person came from. Share the account-creation step with site sign-up instead of copying it.
2. **Join from the program page.** Offer apply or register according to the program's admission settings. Signed-out people sign in or sign up and return. Existing consent, capacity, waitlist, age and payment rules decide the outcome.
3. **My sites.** Correct the related-sites read to the delivering sites, with current and past relationships distinguished. Show affiliated and followed sites separately, and add follow and unfollow to public site and program pages.
4. **Site reporting.** Count applications, enrollments, starts, completions and assessment passes by delivering site, then by the organization's accepted network relationships. Show unknown as unknown.

Slices 1 and 3 change the database; slice 4 may. Nothing here authorizes primary application.

## Overlap and migration order

Checked December 28, 2026 at 03:40 UTC.

- Slice 1 overlaps `claude/tender-wozniak-reks8e` (`535275f1`, not merged), which adds an emailed-code family account at `/start/family` with provisional migration `0224-family-self-service`. Do not build a second sign-up. Extend that work so an adult learner without children can use it. Today every account it creates is treated as a family (`actor_is_family`), and sign-up ends at My Family instead of the program the person came from.
- The product owner suggested `0225` for this assignment on December 28. It is not allocated: main's manifest ends at 0222, and the register accepts only the next contiguous id. `0223` is claimed on `verify/allocate-0223-retries`. Until 0223 and 0224 are registered, author the slice 3 SQL as an unregistered candidate.

## Acceptance

- A person with no invitation signs up from a public program, returns to it and enrolls. They hold no organization role.
- The same account enrolls in programs at two unrelated organizations. Both appear in My sites; neither organization can read the other's enrollment.
- An organization with several sites delivers a program at one: only that site becomes an affiliated site.
- Following a site creates no enrollment and reveals nothing to its staff. Unfollowing leaves enrollments unchanged.
- Withdrawal or completion moves the relationship to past without losing history.
- An email that already has an account receives the same response, and no duplicate person is created.
- Replayed requests, wrong and expired codes, closed registration, full classes and underage applicants are covered under restricted roles and in the browser at 390 pixels.

## Decisions needed from the product owner

1. **National programs.** When a national body runs one online program, how is a local church credited? Recommended: the church offers the program through its own site, so enrolling there credits that church. A learner who joins nationally is credited to the national site. SC-01 currently expects learners to select an affiliation and churches to take part without a site; it needs revision once this is decided.
2. **Minors.** Recommended: only adults sign themselves up; a guardian creates and manages a child's participation. Confirm the minimum age and required consent with qualified counsel.
3. **Automatic affiliation.** Recommended: an application shows as pending and enrollment makes the person affiliated. Neither turns on marketing messages.

## References

- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Site sign-up log](../../log/2026-12/2026-12-18-site-signup.md)
- [SC-01](../../../scenarios/01-COGIC-ISSACHAR.md)
