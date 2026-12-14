# Native curriculum offering publication

## Meaningful changes

Issue #134 / AR-13. Added ordered native curriculum version association to the existing Programs publication command through an additive database signature, reusing the existing command and transaction. The existing signature retains its behavior and shares a publication identity lock. New associations require same-owner approved published curriculum, native manifest and no effective withdrawal; exact ordered replay preserves pins and changed order or duplicate input is rejected. No new tables, publication service or post-publication association API.

## Verification

Executed the exact candidate functions and expanded combined scenario in one rollback transaction on approved disposable PostgreSQL. Two courses were authored, reviewed and published by existing restricted commands; the new offering was created through publication, not inserted. Draft and foreign curriculum, duplicate pins and reordered replay were rejected. Verified persisted ordered associations. All earlier regression assertions reran. Independent readback: zero offering-course rows, orders and licenses; added signature absent after rollback. Canonical staging and scenario runner now consume this candidate. Latest exact-main CI must run again.

## Remaining work

The SQL signature is unallocated and private outside disposable acceptance. Existing Programs API/SDK integration requires coordinated migration and activation. Price management, bilateral revenue-share agreement workflow, and real identity/Files/publisher-to-buyer application acceptance remain unresolved. Native curriculum author/review/publish permissions and historical direct SQL regression setup do not establish full product acceptance. No primary writes.

## References

- [Issue #134](https://github.com/bryanhkelly/becomuna/issues/134)
- [Prior accepted baseline](https://github.com/bryanhkelly/becomuna/commit/c0e9ddeb36074b951a5a39c9844b52b495e326e8)
