# Readable record and site addresses

## Meaningful changes

- Records open at their name and short id, such as `/classes/algebra-1-<short id>`: classes, programs, organizations, courses, deployments, offerings, organization events, campaigns and marketplace listings. Every other record id, and record ids in the query, use the short id. The id alone identifies the record, so names may repeat or change.
- Sites with claimed names open at `/o/<organization>/<site>/…` for settings, launch and website. They resolve through the existing `resolveFriendlySiteIdentity` operation.
- The translation is at the router boundary, following the CAN OS short id codec and friendly site routes (can-os PR 363). Pages and links keep UUIDs, and existing UUID addresses still open.
- People are never named in an address.

The product owner then directed six follow-ups on December 27 ("make all of the recommended changes"):

- **Site names can change.** `claimFriendlySiteIdentity` now also renames, and the Site address section of Site settings offers it. Each old name stays reserved for the site or organization that gave it up, so old links open the site at its current address and nobody can take them over. This is migration `0198-site-address-rename`; the API contract is unchanged. Brentwood is pinned to a revision whose section says names can change.
- **An address is suggested during setup.** Launch Studio's forms have a Site address step for organization administrators. It suggests names from the organization's and site's names; the person confirms them in Site settings.
- **Site links open across organizations.** The resolver call no longer names the current workspace. When the site is in another of the person's organizations, the page offers to switch and then opens the site.
- **Links carry names sooner.** Names are learned when lists load, from an explicit list of id and name fields that has no person fields.
- **Public program and event pages name one canonical address** for search engines.
- **Links the server sends were reviewed.** Emails link only to general pages and token links, with no record ids. The class announcement push opens a UUID path that is never displayed and becomes readable when it opens, so nothing changed.

## Verification

- The first slice passed `browser-regression` in CI at 7687faa6 (run 52051121054).
- With the follow-ups, locally: 413 web and 75 SDK tests, types, lint, formatting, architecture, Brentwood and migration checks pass. All database scenarios pass, including rename, reserved old names and denied access, and fresh and upgraded catalogs match (PostgreSQL 16; CI uses 18).
- Brentwood at the pinned revision: all 1,116 Storybook tests, unit tests and static checks pass.
- The changed browser regression steps and the API integration tests were not completed locally; CI runs them.

## Remaining work

- Run `verify` and `browser-regression` in CI on the integration revision.
- Apply `0198` to primary after the API release that carries it, with the owner's authorization. Until then a rename is refused as already used, and first claims work.
- The pinned Brentwood revision is on a branch, not on Brentwood main.
- Plain Brentwood links take their readable form when reached by pointer or keyboard; their markup holds the UUID until then.

## References

- [Record addresses](../../../engineering/WEB-APPLICATION-COMPOSITION.md#record-addresses)
- [URL work record](../../work/URLS.md)
