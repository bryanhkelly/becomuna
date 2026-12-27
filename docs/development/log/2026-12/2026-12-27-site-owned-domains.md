# Sites connect their own domains

Date: 2026-12-27 UTC. Product owner directed, December 27: "Yes" to sites' own domains, with `aepistle.com` as the connecting domain.

## Meaningful changes

A site could request a domain, but nothing ever connected one.

- **Migration `0216-site-owned-domains`.** A command records what the domain provider reported, and a read lists a website's own domains. A confirmed domain is active while the site's launch approval stands and closes when it does not. Requesting a domain again returns it as it stands. Another website cannot take it.
- **API.** `requestWebsiteDomain` registers the domain with Cloudflare, or finds it there, and records the answer. An unclear answer changes nothing. `listWebsiteDomains` is new. Any origin may use the public website routes; every other route keeps its origin list.
- **Web.** Website and brand shows the DNS record and the connection. On a site's own domain the application shows the website at `/` and sends every other path to Becomuna.
- **One DNS record.** The certificate check now uses the CNAME record itself, so the site adds no TXT record.

## Verification

- `scenarios/site_owned_domains.sql`: both orders of confirmation and launch approval, suspension, a lost confirmation, another website's and another tenant's attempts, and withdrawal.
- `launch-workflows.test.ts` with a synthetic provider: waiting, unanswered, connected, opened without signing in, a platform name refused, and cross-origin access limited to public website routes.
- Provider and web unit tests. The production web build, opened in Chromium at a stand-in school domain, showed the website and sent `/sign-in` to the application.

Nothing has been tried against Cloudflare.

## Remaining work

- Product owner: add `aepistle.com` to the Cloudflare account, then the settings in [runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md).
- Release the API, then apply 0216 to primary after 0211 to 0215, with the product owner's authorization.
- Connect one real domain and open it. Bare domains such as `school.org` are unconfirmed: many DNS services do not allow a CNAME there.
- Removing a domain. The Website domain form's description in Brentwood predates this.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
