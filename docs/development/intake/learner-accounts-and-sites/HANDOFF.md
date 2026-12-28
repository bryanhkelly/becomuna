# Learner accounts and site relationships: handoff

Written December 28, 2026, 03:45 UTC. Branch `claude/peaceful-bohr-fcyvkr`; main was at `02139a8c`.

**State: analysis and a proposed brief only. No product code, migration, contract or primary change exists.** Findings come from reading source, not from running the application. The work is unassigned: it is not registered in STATE.json and has no migration number.

Read this first, then the [execution brief](EXECUTION-BRIEF.md) for rules, slices and acceptance.

## The goal

The product owner directed (December 28): church and community organizations come first; Becomuna is the central account authority; learners apply to or enroll in programs and are then affiliated with, or following, a site; learners can also join a program across town.

So an adult should be able to open a public program page, create one Becomuna account without an invitation, return to that program and join it. The program's site becomes one of their sites. No site owns the account.

An earlier idea, asking learners to choose their church at registration, is **rejected**. Do not revive it.

## What was found

1. **No learner sign-up on main.** Accounts come from a staff invitation or from `completeSiteSignup`, which also makes the person an organization administrator.
2. **The public program page is a dead end.** `apps/web/src/pages/public-program-page.tsx` says registration is open but has no action. `public_program_page` returns no deployment or class id, so a join button probably needs a database read change. This corrects the earlier statement to the owner that it should need no migration. Check first whether an existing public read, such as `listPublicWebsiteOfferings` (which returns `deploymentId`), is enough.
3. **Enrolling across town is mostly supported.** `can_see_deployment` admits any signed-in person while an open-audience window is open, and `enrollment_actor_may_represent` lets people act for themselves. This is unproven for a new account and across unrelated organizations.
4. **A possible cross-town blocker in the web app.** `learningDecision` in `apps/web/src/lib/learning-destination.ts` returns `unavailable` when a link names an organization that is not among the person's workspaces, if they have any workspace. A leader at one church following such a link to another church's class may be refused. Test this early.
5. **The affiliated-sites read is inaccurate.** `list_my_related_sites` (migration 0194) joins `operation_sites`, so it lists every site of the operation instead of the delivering sites in `deployment_sites`. It also omits applications, and drops completed enrollments unless an operation profile exists.
6. **Following exists as favorite sites,** shown only in `account-sites-panel.tsx`.
7. **Church-level reporting has no data.** Nothing writes `participation_attributions`. The brief proposes crediting the delivering site instead.

## Overlapping work: resolve before building

`claude/tender-wozniak-reks8e` (`535275f1`, unmerged) already adds emailed-code sign-up at `/start/family`, with children and guardian confirmation. Its log reports verification on a disposable database; that was not repeated here. Extend it; do not build a second sign-up. It needs three changes for this goal:

- `actor_is_family` treats every account it creates as a family, so an adult learner would be offered family pages.
- Sign-up ends at `/family` instead of the program the person came from.
- Tables, routes and wording say "family". Renaming is cheapest before it merges.

That session has not been contacted. The product owner was asked whether to request the change and has not answered.

## Migration numbers

| Id   | State when written                                                                                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0222 | Last in main's manifest                                                                                                                                                                                                                                     |
| 0223 | Claimed by `0223-exact-retries-and-conference-overlap` on `verify/allocate-0223-retries` and `verify/retries-and-conferences`, not yet on main. `claude/hopeful-lovelace-wme9hr` and `verify/family-scope-pagination-0223` also used it and need another id |
| 0224 | Provisional, `0224-family-self-service`                                                                                                                                                                                                                     |
| 0225 | Suggested by the product owner for this work; not allocated                                                                                                                                                                                                 |

Recheck these before relying on them. The next contiguous id must be allocated on main before a migration is registered; keep new SQL as an unregistered candidate until then.

## Next steps, in order

1. Get the owner's decision on widening the 0224 sign-up to any adult, and who does it.
2. Prove finding 4 and cross-organization enrollment with a failing or passing test.
3. Build joining from the program page, after settling the read in finding 2.
4. Draft the corrected My sites read, then follow and unfollow on public pages.
5. Add reporting by delivering site.

Steps 2 and 4 do not depend on step 1. New or changed screens start in Brentwood, as AGENTS.md requires.

## Open decisions for the product owner

1. How a church is credited when a national body runs one online program. Recommended: the church offers it through its own site. This changes SC-01, which lets churches take part without a site.
2. Whether minors may create accounts. Recommended: adults only, with counsel confirming age and consent rules. Needed before sign-up goes live.
3. When affiliation starts. Recommended: pending on application, affiliated on enrollment.

## Related direction, outside this package

A comparison with Canvas, Google Classroom, Moodle, Blackboard, Coursera, PowerSchool and Infinite Campus led to this work. Its advice was to prove SC-01 with a real organization before adding breadth. The other pilot gaps it named are bulk church invitations, verified production email, survey results that can be read back, accessibility testing and an SC-01 run; none has been started here.

The product owner has since moved this session to gradebook and student records. Nobody is working on this package.
