# Saved views, favorites and recovered drafts

Horizontal slice 7. Migration `0280-saved-views-and-favorites`, not applied to primary.

## Meaningful changes

- **Saved views.** On People, Classes, Enrollment, Documents, Work queue and Attendance, a person saves the filters showing, under a name, then opens, renames or removes them. The Classes view moved into the address so that it can be saved. Views are private to the person and the organization, and hold allowed filters only. Search words are not saved.
- **Favorites and recent.** Class, program, site program, organization, event and person pages have a Favorite button. Favorites and recently opened records show in search and on the learner, family, registrar and site leader Homes. The general Home shows recent records only. Names are read each time, and a record the person can no longer open is left out. The device used to keep the names of recent records; it now keeps only a kind and an id, and the old lists are removed.
- **Drafts.** These come back after a closed tab: application details (grade, previous school and message only), Program Studio steps except pricing and review, assignment writing, a learner's written answer, class announcements, new messages and replies. They stay on the device for at most 24 hours, and go at saving, giving up, the end of the session or another person signing in.
- **Contextual AI.** Nothing was added. See Remaining work.

## Verification

- Passed: formatting, lint on changed files, typecheck (API, web, SDK), `db:verify`, `architecture:check`, `brentwood:check`, `brentwood:pages`, `features:check`, 731 web unit tests and 491 API unit tests.
- In a disposable database: `saved_views_and_favorites.sql` twice, `record_search.sql`, the catalog check, and the forward file on the previous schema, which gave the same schema as a fresh build. The migration wrapper itself was not run.
- `migrations:check` and `docs:check` still report the migration's place: `0278` and `0279` are held by other branches, and `STATE.json` is the coordinator's. Moving the migration behind them settles this.
- Not run: the API integration suite, which has new accepted and refused requests for all six operations, the whole scenario runner and the browser suite. Nobody has looked at the new controls in a browser yet.

## Remaining work

- Programs, invoices and gradebook lists keep no filters in the address, so they have no saved views yet. Reports keep one filter, but their Brentwood page has no slot for the control.
- Brentwood's workspace Home has no slot for favorites, and Program Studio has no slot to say that a draft was brought back.
- Website inquiries have no reply form, so there is no draft to recover.
- The shared AI foundation is not ready for ordinary pages. Its registered jobs are launch intelligence, launch conversation, knowledge enrichment and instruction design. A new use needs:
  - a job type for each kind of help, such as drafting text or summarizing a record;
  - an authority for page text. Today's job authority names a source asset, its digest and a rights grant, and there is no such record for a page or a learner's data;
  - an organization's decision about what may be sent to a provider, above all for minors;
  - a read that tells a screen whether help is available, and a route to ask for it;
  - a proposal that a person approves or refuses, outside Launch Studio;
  - a live provider and an active worker, which `STATE.json` lists as remaining.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md), Everyday continuity
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Horizontal product capabilities](../../work/HORIZONTAL-PRODUCT-CAPABILITIES.md)
