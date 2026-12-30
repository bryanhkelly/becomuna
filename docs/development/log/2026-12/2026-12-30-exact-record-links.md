# Links open the exact conference, assignment and person

First slice of the [horizontal product work](../../work/HORIZONTAL-PRODUCT-CAPABILITIES.md). The calendar, notifications and Home already read which record an item is about, but several opened a general list.

## Meaningful changes

- Conferences and assignments have one address each in `record-routes.ts`. Three hand-built copies of the assignment address now use it.
- The Conferences page keeps the open conference in its address, so a link opens it and Back closes it. It can be named by its booking, or by its start time and series where a calendar knows only those. If it is no longer listed, the page says so.
- Workspace and account calendars open the conference and the assignment due.
- Conference, class clash and assignment due notifications open that conference or assignment.
- Home opens the conference, the child and the student's records it names.

No API or database change was needed.

## Verification

All web unit tests pass, with new cases for each address and for finding a conference by time.

## Remaining work

- Session duties and account calendar family items name no record their page can open yet.

## References

- [Product cohesion](../../work/PRODUCT-COHESION.md)
