# December 27 — role menus, one Home and My Learning records

Date: 2026-12-27. Product-owner directed: the owner approved the [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md) and authorized its first two steps. No migration, API or generated contract changed. The work is on a branch for the owner's review and is not merged.

## Meaningful changes

- Each role has the short menu the owner approved, held as data in `roleMenus`. A person with several roles gets one menu without repeats. A test fails if a menu differs from the approved list.
- The "Unassigned links", "Not yet placed" and "Needs another role" groups are gone. Of the 73 pages an administrator saw under "Unassigned links", 47 have a settled place: 14 in a role's menu, 30 opened from Home, another page or the account menu, and 3 retired by redirect. The other 26 wait in one folded "More" group until their step of the map. An administrator no longer sees pages that only other roles can open.
- "Find a page" still finds every page the person can open, including those no longer in the menu.
- `/` is Home for every role. Learners, guardians, registrars and site leaders each get their Brentwood dashboard with real data; teachers and facilitators keep theirs, with a "What needs you" list added. Other roles keep the general Home.
- "What needs you" draws on existing reads: assignments due and not submitted, applications waiting on the person, field trip decisions, absence notices and excuse requests, unfinished site setup, offered roles and unread notifications. A list that fails to load is reported, never shown as nothing to do.
- My Learning's row of 11 links is replaced by a Records section with released grades, attendance, transcripts, report cards, certificates and records released by the school. A class card offers "Request a class change".
- `/learning/school` and the three `/start/*` pages redirect to where their content now lives. Help is in the account menu.

## Limitations

- The shared Work queue is step 4 of the map. Until then the Gradebook keeps its place in the teacher menu, and the other menus have no entry for it.
- Facilitators get the People menu item once it holds the people in their sessions (step 5).
- A child's card on the family Home opens My Family, because a page for one child is step 3.
- The registrar and site leader page titles ("Registrar command center", "Site leader command center") and some panel titles are fixed in Brentwood.

## Verification

- Passed locally (Node 22, not the pinned Node 24): 414 web tests, web typecheck, lint, web production build, architecture check, documentation checks, and `brentwood:check`, `brentwood:test`, `brentwood:pages` and `brentwood:audit`.
- `web-browser-regression.mjs` passed on a disposable PostgreSQL 16 database (CI uses 18): 10 synthetic personas on phone and desktop widths, now including the Records section and the retired learner and family addresses.
- That run used the container's installed Chromium and a pause after each Program Studio step. Without the pause it stops at "Save rules", and unchanged main stops at the same place in the same environment.

## Remaining work

- The owner reviews the menus, Homes and My Learning on the branch. Then CI `verify` and `browser-regression` must pass on the proposed revision before main moves.
- Steps 3 to 8 of the map, which empty the "More" group.
- Program Studio clears answers typed before its saved data has refreshed. Found here, present on main, not fixed in this slice.

## References

- [Navigation model](../../../../apps/web/src/navigation-model.ts)
- [Home tasks](../../../../apps/web/src/lib/home-tasks.ts)
- [Menu tests](../../../../apps/web/tests/navigation-model.test.ts)
