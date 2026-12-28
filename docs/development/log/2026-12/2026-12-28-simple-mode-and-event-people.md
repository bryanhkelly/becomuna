# Site staff can be invited to events, and small organizations get a simple mode

Date: 2026-12-28. Product-owner directed: "Build both". Capabilities `CAP-017` and organization setup.

Status: **merged to main and applied to primary at 2026-12-28 07:33 UTC, before the API release and before CI finished, as the product owner directed ("Can you skip the full verify, checks and tests and merge and migrate").**

## Meaningful changes

- **Invitees** (`forward/0231-event-people-across-scopes.sql`, 0231): a teacher whose role was at a site was missing from the invitee search of that site's own events. The shared rule counted only roles on the operation itself. It now also counts current roles on a class or delivery within it, a linked site, and the organization that runs it. Search, invitations, meeting hosts and members-only events all use it. Other organizations and network roles stay out.
- **Structure** (`forward/0232-organization-structure.sql`, 0232): `organization_structures` holds two answers, more than one location and separately run programs. Reading needs a current role in the organization; changing needs `manage_organization`, and is audited.
- **API**: `getOrganizationStructure`, `setOrganizationStructure`. OpenAPI and SDK regenerated; only additions.
- **Web**: with one of each, the header names the organization once, Add a person asks for a role and not where it applies, and the organization page leaves out Operations and the create forms. The questions are a Launch Studio step and a panel in organization settings. If the answers cannot be read, forms show every level.

## Limitations

- The questions are not on the first sign-up form, which Brentwood owns. They are the first Launch Studio step.
- The invite and assign-role forms on an organization's own People page are Brentwood forms that always draw "Applies to". They offer only the places in use and fill in the record.
- The sidebar item Operations opens site settings and keeps its name.

## Verification

- `event_people_across_scopes.sql` failed before the change and passes after it. The full scenario run passes with both.
- `organization-structure.test.ts` runs the API as `becomuna_api_runtime`: defaults, saving once, refusing No with two sites, refusal for outsiders and teachers, and a site teacher refused before their role and found and invited after it.
- API and web unit tests, lint, types, architecture, Brentwood, migration and documentation checks pass. The production web build was checked in a browser with a new organization. Every API integration suite passes, run one file at a time. CI on the merged commit `b73df80a` then failed twice, both on tests that expected the old behavior: the browser regression picked a program operation in an organization with one, and `launch-workflows.test.ts` treated a teacher of the same operation as an outsider. The tests now cover both modes and use a teacher of another organization. The full browser regression passes locally.
- On primary, read only: the reported teacher counts for the operation, and nobody counts without a tie to the organization that runs it.

## Remaining work

- None. The API release that carries `getOrganizationStructure` went live at `75cbe64d`, read back at 2026-12-28 08:37 UTC; all three checks passed on that commit.

## References

- [Invitee rule](../../../../packages/database/schema/forward/0231-event-people-across-scopes.sql)
- [Structure](../../../../packages/database/schema/forward/0232-organization-structure.sql)
- [Integration test](../../../../apps/api/tests/integration/organization-structure.test.ts)
- [Screen rules](../../../../apps/web/src/lib/organization-structure.ts)
