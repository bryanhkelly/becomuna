# Records are chosen by name, and site leaders use the Marketplace

Date: 2026-12-27 UTC. Product owner directed, December 27: "Marketplace should be available to single sites. Start cycle 1" and "Proposal approved. Proceed". Scope: the [approved proposal](../../intake/product-cohesion/MISSING-LISTS-PROPOSAL.md).

## Meaningful changes

- Migration `0204-record-choices` adds two reads. `GET /organizations/{organizationId}/record-choices` lists records of one kind by name, each under the permission of the command that uses it. `GET /classes/{classId}/my-assessments` lists what a learner may start.
- Migration `0205-marketplace-for-sites` lets site leaders browse and order curriculum. The leader of the organization's only open site also sells. `GET /organizations/{organizationId}/marketplace-access` answers what applies.
- Forms across the organization, enrollment, registrar, class, attendance, assessment, reporting, credential, website and Marketplace pages use one searchable choice field instead of a typed reference. Dependent choices wait for, and are cleared by, the choice they depend on.
- Surveys and class assessments started earlier can be continued by name.
- Attendance offers the learners enrolled on the chosen date and uses their recorded arrivals as evidence.
- Rescheduling or cancelling a session no longer asks for its current times. The command names the times shown when the session was chosen, so a change made meanwhile is still refused.

## Still typed

- A partner organization, a sponsor's opportunity and another publisher's curriculum: organizations must not browse each other.
- Receipt, bank and license numbers a person holds on paper.
- Survey answers are never listed.

## Verification

- `scenarios/record_choices.sql` passes on a fresh load of the compiled schema.
- `marketplace-sites.test.ts` passes over HTTP with restricted roles: one-site leader, a second open site, a draft site, another organization.
- Web unit tests, type checks, lint, migration and documentation checks pass.
- `scripts/web-browser-regression.mjs` passes against a seeded disposable database. It covers a site leader opening the Marketplace and an offer they may order, and a registrar choosing sessions to reschedule and cancel.
- Not checked in a browser one by one: the choice fields on the remaining converted forms. The full API suite was left to GitHub's required checks.

## Remaining work

- Neither migration is applied to primary; each needs the product owner's authorization. 0204 may go before its API release. 0205 must follow it.

## References

- [Approved proposal](../../intake/product-cohesion/MISSING-LISTS-PROPOSAL.md)
- [Partnerships and marketplace](../../../product/PARTNERSHIPS-AND-MARKETPLACE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
