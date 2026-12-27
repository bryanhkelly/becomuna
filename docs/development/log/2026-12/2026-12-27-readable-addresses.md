# Readable record and site addresses

## Meaningful changes

- Records open at their name and short id, such as `/classes/algebra-1-<short id>`: classes, programs, organizations, courses, deployments, offerings, organization events, campaigns and marketplace listings. Every other record id, and record ids in the query, use the short id. The id alone identifies the record, so names may repeat or change.
- Sites with claimed names open at `/o/<organization>/<site>/…` for settings, launch and website. They resolve through the existing `resolveFriendlySiteIdentity` operation; the API and database are unchanged.
- The translation is at the router boundary, following the CAN OS short id codec and friendly site routes (can-os PR 363). Pages and links keep UUIDs, and existing UUID addresses still open.
- People are never named in an address.

## Verification

- SDK tests, all 402 web tests, types, lint, formatting, Brentwood page and usage checks, the architecture check and the documentation check pass locally.
- The browser regression on a disposable PostgreSQL 16 (CI uses 18) passed the site settings, Launch Studio, people, claimed site name and program creation checks, then stopped in Program Studio at the calendar step. Unmodified main at 5c72070 stopped at that step, and in another run at the step before it, in the same environment, whose Chromium is not the pinned one. The checks after that step have not run.

## Remaining work

- Run `verify` and `browser-regression` in CI on the integration revision.
- A site address opens only in the workspace of the site's organization, and a claimed name cannot be changed.
- Plain Brentwood links take their readable form when reached by pointer or keyboard; their markup holds the UUID until then.

## References

- [Record addresses](../../../engineering/WEB-APPLICATION-COMPOSITION.md#record-addresses)
- [URL work record](../../work/URLS.md)
