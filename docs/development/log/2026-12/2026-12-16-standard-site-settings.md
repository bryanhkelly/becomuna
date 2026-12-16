# Standard site and institutional settings

## Meaningful changes

Owner-directed WS-ECOSYSTEM-STABILIZATION / SC-03-01. Launch Studio is optional onboarding and orchestration, not the owner of institutional settings. Standard administration must be accessible after establishment, without creating or reopening a launch. The organization settings page now loads its authorized site directory through the generated SDK with cursor readback. Organization site links open a dedicated site settings route. The existing site read, friendly route claim, space creation and revision-checked lifecycle commands are reused. Space creation is moved from the generic organization form to the selected site, removing manual site ID entry. Website and brand administration and Launch Studio remain distinct destinations. No new storage or public renderer is introduced.

Follow-up: delegated site leaders retain scoped website and Launch Studio entry. Existing organization-only route identity, facilities, lifecycle and people commands are not exposed to a site-scoped workspace until those contracts support delegated authority. The new profile-settings candidate is tracked separately in PR #196.

## Verification

Source inspection and registered route assertions added. The browser regression now navigates from institutional settings to the site record as the synthetic delegated leader, verifies scoped actions and the absence of organization-only commands, and checks mobile and desktop layouts. This new browser case has not yet passed CI. Canonical CI, independent review, and browser mutation acceptance remain outstanding. No new migrations are needed for these existing commands. Production SHCU has not been established; the observed primary database has no SHCU organization, website, publication or class records. A signed-in authorized organization administrator must establish it using the existing organization, operation and site commands. Do not bypass the authorization boundary or invent a legal entity, address, domain or staff role.

## Remaining work

Extend the owning organization domain and approved Brentwood page composition rather than adding a parallel settings model:

- General organization profile (display and legal name, approved contact and location); site profile (display name, type, address, contact, IANA time zone, delivery location and approved operation associations). Use existing entity records and contact/location relationships where available. Add canonical read/write APIs only for verified gaps. Preserve UUID identity and use audited, revision-checked updates with replay and denial tests. Do not claim mutable settings until persistence exists.
- Route identity: show current assigned slugs on reload through a scoped read projection, distinguish host/domain and app path, and preserve existing immutable claims.
- People/access: distinct organization administrator and delegated site administrator capabilities; scope every command and list to the exact authorized site, never infer authority from a role label.
- Facilities: list/read back spaces, edit eligible fields and lifecycle via owning domain, including zero capacity and virtual spaces.
- Website/brand/domain: existing versioned publication workflow with assets, preview, approval and DNS verification; separate draft, approved and live state. No new launch prerequisite.
- Operational defaults: calendars, registration policies, communications, credentials and applicable program delivery settings through their respective canonical domains, not a catch-all JSON settings table. Do not configure unavailable settings as successful.
- Launch Studio must read/write the same canonical settings through the same commands, and reflect manual changes in readiness. No duplicate launch-only records or forced AI.
- Verify tenant isolation, read-only view, site admin versus organization admin, conflict and retry, reload/readback, and end-to-end SHCU establishment and publication on the authorized targets. Promote approved Brentwood presentation artifact only after its package gates.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [SHCU scenario](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
