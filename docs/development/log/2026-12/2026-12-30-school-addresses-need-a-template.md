# School addresses open only for template websites

Date: 2026-12-30 UTC. The product owner said the SHCU site should not open because it is not rendered by the engine from a template, and directed "Yes" to a guard. Follows [default site addresses](2026-12-29-default-site-addresses.md).

## Meaningful changes

- **Public website.** At a default address or a site's own domain, a published website made without a template the renderer draws is not found. The address on Becomuna is unchanged.
- **Default address.** Publishing gives one only to a website made from a template, and `getWebsiteAddress` names one only then.
- No migration and no contract change.

## Verification

- `website-template-install.test.ts` on a disposable PostgreSQL 18: a template website is given a default address and opens there, a second gets the longer form, a third none; the institutional publication probe passes there.
- `launch-workflows.test.ts`: a website without a template is given none, and stays closed at its requested address and own domain while its address on Becomuna works.
- Primary `becomuna_v1` was read, not written: it holds no websites, so nothing published closes.

## Deployment since the last entry

Routes for `aepistle.com` send `*.aepistle.com` to the web Worker, with no-Worker routes for `www`, `dev`, `autodiscover`, `sip`, `lyncdiscover` and `_domainconnect`. The web build has `VITE_APP_ORIGIN`. An unknown name shows that the website is unavailable.

## Remaining work

- `SITE_ADDRESS_DOMAIN` on the API, after it runs this change.
- The SHCU drafts still need the two page decisions in STATE.json before they render.
- The public events, offerings and inquiry routes still answer for a closed address of a published website. Its page never calls them.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
