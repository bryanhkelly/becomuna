# One search for pages and records

Date: 2026-12-27 UTC. Cycle 5 of [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md). Product owner directed, December 27: "start cycle 5 once cycle 4 is live".

## Meaningful changes

- "Find a page" is now "Search", in the same place and with the same Control+K shortcut. It still finds pages, and now also finds records by name. There is no new page or menu item.
- Everyone can find their own children, the people on their own People page and the classes they learn in or teach.
- Staff also find the people, classes, programs and sites of the organization they are working in.
- A result opens the record's existing page. Each kind repeats the access rule of that page, so search adds no access. Nobody searches in the name of a person they act for.
- Every word typed must begin a word of the name, in any order. At most five of each kind appear, with an exact name first.
- The request log replaces what was typed, because it is often a person's name.

Migration `0221-record-search` adds the read `search_my_records` and changes nothing that exists. The older `search_directory_page` has no caller; it matches whole words and refuses everyone without directory access, so it was not extended.

## Site leader menu review

The nine items stay. The live site holds no evidence for a merge: its recorded page openings by site leaders and administrators come from one person, between December 18 and 20, before the current menus were released.

Two candidates to look at once several site leaders have used the menu:

- Programs and Curriculum, if leaders move between them for one task.
- Marketplace under Operations, if most sites open it rarely.

Search now reaches every page and record from anywhere, so a merged item would stay one step away.

## Verification

- `scenarios/record_search.sql`: administrators, site leaders, teachers, learners, guardians and outsiders, an ended guardian authority, wildcards and refused input.
- `family-tutoring.test.ts`: a guardian finds their child over HTTP.
- `navigation-cohesion.test.tsx` and `health.test.ts`: grouping, addresses and the log.
- The browser regression searches as a guardian and a registrar and opens the record each finds.

## Remaining work

- Invoices, events, messages, files and assignments are not searched.
- A person who works in several organizations finds work records in the one they have selected.
- Migration 0221 is not applied to primary. It only adds a read, so it can be applied before or after its API release. Until it is, the box still finds pages and says that records could not be loaded.

## References

- [Placement map](../../intake/product-cohesion/PLACEMENT-MAP.md)
