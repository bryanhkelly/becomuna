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

## Primary application

Applied to `becomuna_v1` at 2026-12-27 21:55:34 UTC, as the product owner authorized ("Yes, authorized to apply 0216"). The API had reported `c3711f8`, which carries it, and reported `a04e8da` afterwards.

- Rehearsed first on a disposable database at 0215, where the scenario then passed and a second run was refused.
- One guarded statement checked the last ledger row and the artifact checksum, applied the artifact and recorded it.
- Read back separately: 216 rows; the four functions and their grants are identical to the rehearsal. The API stayed ready.
- Primary had no website domains, so no data changed.

Schema `f617281bbc997aec1d9f09e29db7fcaae9b5ecc26fba2c800587aae4d0de7a71`, model `bdfc0cfed0f2b9056da0a40e4a25174cea5d08d3e54fc398cf1d1273288467f4`.

## Remaining work

- Product owner: add `aepistle.com` to the Cloudflare account, then the settings in [runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md).
- Connect one real domain and open it. Bare domains such as `school.org` are unconfirmed: many DNS services do not allow a CNAME there.
- Removing a domain. The Website domain form's description in Brentwood predates this.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
