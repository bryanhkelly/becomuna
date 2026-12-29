# Sites get a default address

Date: 2026-12-29 UTC. The product owner asked for `shcu.aepistle.com` as a default beside `shcu.org`, and directed "yes build it". Based on Becomuna main `1d6aed70`.

## Meaningful changes

- **API.** Publishing a website gives it an address under `SITE_ADDRESS_DOMAIN`, made from the claimed organization and site names. A site leader may also request that address by name; any other name under the domain is refused. `getWebsiteAddress` returns it as `siteAddress`. A failure to give one never fails the publication.
- **Web.** Website and brand links the default address when there is one. A connected domain no longer reads as unavailable when no domain provider is configured, and the domain field does not start with the default address.
- No migration. The address is an ordinary row of `website_domains`, so 0216 already opens and closes it with the launch approval.

## Verification

- `launch-workflows.test.ts` on a disposable PostgreSQL 18: requested by name, the longer form on publication when another website holds the first, kept on a repeated publication, opened without signing in, other names refused, closed on withdrawal.
- Unit tests for the names, reserved names, configuration and the web wording.

Nothing has been tried against Cloudflare, and no environment has the setting.

## Remaining work

- Cloudflare routes for `aepistle.com`, then `SITE_ADDRESS_DOMAIN` on the API and `VITE_APP_ORIGIN` in the web build, as [runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md) describes.
- Websites published before the setting get an address when next published or when a site leader requests it.
- Sites' own domains still need Cloudflare custom hostnames, which the zone does not have.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
