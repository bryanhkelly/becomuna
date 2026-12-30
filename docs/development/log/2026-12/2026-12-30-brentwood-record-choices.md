# Pages choose records by name: Brentwood 6a02152f

Date: 2026-12-30 UTC. Based on main `f6e1294a0`. Implementation only; not independently accepted.

## Meaningful changes

- The web app pins a local pack of Brentwood main `6a02152fadecc3d753633b6a764c05858ddff4ba`, replacing `2d70e999`. SHA-256 `39f5c00961671c698a033fe5730e2c2f3210934072256c41ffac00cf4620c674`. `ciRunId` is null. Thirteen pages import their page exports from `@becomuna/brentwood/pages`.
- **Child pickup.** The child comes from the rooms the person supervises today. The adults come from the release-collector read for that child, and choosing another child clears the adult. The server still decides and records the pickup.
- **Website and brand.** Websites, versions, brands and review documents are chosen by name. Versions a command would refuse are shown but not offered.
- **Campaigns.** The mailing list is chosen by name and the sender is named.
- **Launch.** Task history names the task and the person. A prerequisite can be any of the launch's tasks, not only those on the page.
- **Accounts.** A platform administrator finds the person by name or email.
- **Professional services.** The learner is chosen from the site program's active enrollments.
- A list that is loading or failed says so instead of looking empty. No migration, contract or permission change.

## Verification

- `listed-choices.test.ts` covers each list's rules. `student-pickup.test.tsx` renders the pickup form against a synthetic API: only the chosen child's approved adults are offered.
- Passed locally on Node 24.24: `typecheck` and tests of the web app, its production build, `brentwood:check`, `brentwood:pages`, `brentwood:audit`, `architecture:check`, `docs:check` and `docs:test`; ESLint and Prettier on the changed files.
- The browser suites were not run. `verify` and `browser-regression` must pass before this reaches main.

## Remaining work

Each of these needs an API read before the page can offer the record by name:

- A scheduled campaign's recipients. The page has no way to enter one, so preparing a single delivery is not possible there.
- Children and approved adults for staff who may record pickups but are not on the child's room duty. Their list is empty.
- A site's earlier launches, and a website's own Go Links. Both are still typed in as a reference.

Learners in professional services stop at the first 495 active enrollments, because that form has no search. The Brentwood size budgets for the whole library and the domain layer remain open.

## References

- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
