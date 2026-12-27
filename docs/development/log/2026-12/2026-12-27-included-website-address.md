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

- The production web build opened `/public/websites/harbor-school--new-hall` in Chromium with stand-in API replies. The site rendered without page errors.
- Both required checks passed on `14f5492`, which is on main.

## Primary application

Applied to `becomuna_v1` at 2026-12-27 18:50:31 UTC, with the live API on `14f5492`. The product owner authorized it ("Yes authorized").

- Model `88d92593b02bde220799339cfdcd8dc7ceb2ae11aae9c3cf991b0ca966cbee81`, schema `749299a7f65aaf6461a534f58f5f50fb03928be5b6d40d7fda982070bf60835b`.
- It ran as one guarded statement through the Neon SQL tool: the runner's migration lock, `0209-enrolled-learner-guardians` as the last ledger row with its checksums, the artifact's SHA-256, then the artifact and its ledger row in one transaction. The same statement was rehearsed on a disposable PostgreSQL 16 database, where a second run was refused.
- A separate read found 210 ledger rows, and the six functions, their grants and the two triggers identical to the rehearsal.
- Primary had no websites, so no address was given. Publishing a website there has not been tried.

## Remaining work

- Publish a real website on the live site and open its address.
- A site's own domain: Cloudflare configuration, ownership and certificate checks, and a web application that recognizes the domain.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
