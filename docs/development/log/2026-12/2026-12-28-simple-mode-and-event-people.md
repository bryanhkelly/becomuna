# Site staff can be invited to events, and small organizations get a simple mode

Date: 2026-12-28. Product-owner directed: "Build both". Capabilities `CAP-017` and organization setup.

Status: **implemented on `claude/lucid-cray-7sijer` and verified on a disposable database. Migrations 0231 and 0232 are candidates: not registered, not on primary, and not authorized for primary. They are registered once 0230 is in the manifest. Do not release this API and web before 0232 is on primary.**

## Meaningful changes

- **Invitees** (`candidates/event-people-across-scopes.sql`, 0231): a teacher whose role was at a site was missing from the invitee search of that site's own events. The shared rule counted only roles on the operation itself. It now also counts current roles on a class or delivery within it, a linked site, and the organization that runs it. Search, invitations, meeting hosts and members-only events all use it. Other organizations and network roles stay out.
- **Structure** (`candidates/organization-structure.sql`, 0232): `organization_structures` holds two answers, more than one location and separately run programs. Reading needs a current role in the organization; changing needs `manage_organization`, and is audited.
- **API**: `getOrganizationStructure`, `setOrganizationStructure`. OpenAPI and SDK regenerated; only additions.
- **Web**: with one of each, the header names the organization once, Add a person asks for a role and not where it applies, and the organization page leaves out Operations and the create forms. The questions are a Launch Studio step and a panel in organization settings. If the answers cannot be read, forms show every level.

## Limitations

- The questions are not on the first sign-up form, which Brentwood owns. They are the first Launch Studio step.
- The invite and assign-role forms on an organization's own People page are Brentwood forms that always draw "Applies to". They offer only the places in use and fill in the record.
- The sidebar item Operations opens site settings and keeps its name.

## Verification

- `event_people_across_scopes.sql` failed before the change and passes after it. The full scenario run passes with both candidates applied.
- `organization-structure.test.ts` runs the API as `becomuna_api_runtime`: defaults, saving once, refusing No with two sites, refusal for outsiders and teachers, and a site teacher refused before their role and found and invited after it.
- API and web unit tests, lint, types, architecture, Brentwood, migration and documentation checks pass. The production web build was checked in a browser with a new organization. Every API integration suite passes, run one file at a time. Neither CI job has run on this code.

## Remaining work

- Register 0231 and 0232 after 0230, add the scenario to `run_scenarios.py`, and remove candidate loading from the integration test.
- Merge and primary application need the product owner's direction.

## References

- [Invitee rule](../../../../packages/database/schema/candidates/event-people-across-scopes.sql)
- [Structure](../../../../packages/database/schema/candidates/organization-structure.sql)
- [Integration test](../../../../apps/api/tests/integration/organization-structure.test.ts)
- [Screen rules](../../../../apps/web/src/lib/organization-structure.ts)
