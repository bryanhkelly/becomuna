# Related records, history and one set of words for approvals

Date: 2026-12-31. Base revision `bc02243fd`. Adds migration `0279-related-records-and-history`, which adds functions and two indexes only. Not applied to primary, and not yet merged.

## Meaningful changes

- **Related records.** Program, site program, class, curriculum and organization pages show a Related records panel: up to five of each kind with a link, and how many more there are. A site's settings list its programs, curriculum and classes. Only records the person may open are named.
- **History.** The same records, and an application, show what happened, who did it and when. It comes from rows that are already stored. An applicant or guardian sees the steps of their own application without staff names, internal notes or earlier decisions.
- **Site program page.** Raw reference numbers are gone; the program is a link by its name.
- **Program and class pages.** Learners in a program link to their record. The class's enrollment link opens for that class.
- **Calendar.** A class session leads to the class's learners, materials, assignments and messages, to the learner's own attendance, and, for administrators, to the page where a session is moved or cancelled.
- **Approvals.** One helper names every state and button: Waiting for a decision, Being reviewed, Changes asked for, Approved, Declined, Withdrawn. "Deny", "Reject" and raw codes no longer appear in admissions, class changes, records transfers, health updates, absence excuses, study groups, curriculum, revenue shares, launch proposals and reporting reviews. Class changes, transfers, health updates and excuses also show when they were asked and what happens next, where the read returns it. An age exception's decision can carry a reason, and the list shows it.

## Verification

- `scenarios/related_records.sql` passed on disposable PostgreSQL 16: administrator, site leader, registrar, teacher, applicant and guardian see what they should; a guardian who only pays, a former guardian, learners, another organization's staff and former staff find nothing.
- The migration applied after `0277` on a disposable database, refused to run before it and refused to run twice; the scenario passed there too. The ledger row for `0277` was entered by hand.
- Formatting, linting, typechecking, `db:verify`, `architecture:check`, `brentwood:check`, `brentwood:pages`, `features:check` and `sdk:prepare` passed. 724 web and 491 API unit tests passed. New tests cover the links, the history words, the shared request words and a refused list.

## Remaining work

- Not run: the API integration suite, the full scenario runner, the full migration replay and the browser regression. `gradebook-published-work.test.ts` now makes an accepted and a refused request for both reads, but was not run.
- `0278` is held by other work, so `migrations:check` fails on this branch until `0279` is rebased on it. `docs:check` fails only on the next id in `STATE.json`, which the coordinator updates.
- Apply `0279-related-records-and-history` to primary before the API release that reads it.
- Purchases, invoices, awards and messages have no related list of their own; the panel links to the page that holds them where the menu offers it.
- Enrollments, invoices and guardian permissions have no history section yet.
- The class change, transfer and excuse reads do not say who asked or who decided, and curriculum review and guardian answers take no reason, so those are not shown.
- A person's own record keeps its existing links and history.
- `SiteSettingsPage` in Brentwood has no place for related records or history. They use the setup list and a drawer. Brentwood's status words are not exported, so the shared words live here.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
