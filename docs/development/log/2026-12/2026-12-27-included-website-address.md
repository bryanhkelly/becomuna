# Published websites get an address on Becomuna

Date: 2026-12-27 UTC. Product owner directed, December 27: "Yes, start on making web addresses go live" and "Do all of the necessary work".

## Meaningful changes

No published website could be opened. A requested address was saved as pending and nothing ever made one active; the launch test did it by hand in the database.

- **Migration `0210-included-website-address`.** Publishing a website, or approving its site's launch, gives it an address such as `harbor-school--new-hall`. It is live only while the launch approval stands. A requested domain must have a dot, so nobody can request an included address. Two triggers bring the address up to date; no existing function is replaced.
- **API.** `getWebsiteAddress` returns the address and whether it is live, awaiting launch approval or not published.
- **Web.** Website and brand shows the address after publishing, as a link, and beside the published revision. The public website page accepts it.

## Verification

- `scenarios/included_website_address.sql` covers both orders of publishing and approval, publishing again, a renamed site, a second website with the same names, a suspended and restored approval, withdrawal, a request for an included address and another tenant's read.
- `launch-workflows.test.ts` publishes a website, opens it without signing in, withdraws it and finds it closed. It passed with six other launch and website test files on PostgreSQL 16, with this migration registered in a scratch copy as the next one after 0203.

Nobody has opened the page in a browser yet.

## Remaining work

- Release the API, then apply the migration to primary after `0205` to `0209`. The product owner authorized that on December 27. Until then published websites there cannot be opened.
- A site's own domain: Cloudflare configuration, ownership and certificate checks, and a web application that recognizes the domain.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
