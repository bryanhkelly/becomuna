# Role acceptance before the workspace, and organization people under Everyone

Date: 2026-12-27 UTC. Product owner directed: role acceptance "should be a second screen/interstitial before landing into the main app", and an invited person should be seen in the People section before their role starts.

## Meaningful changes

- **Role acceptance screen.** Accepting an access invitation activated the account but left the role pending, and nothing said so. A signed-in person with no active organization and at least one offered role now meets `RoleAcceptanceScreen` in place of the workspace shell. Accepting stays deliberate and uses the existing `acceptRoleAssignment` command; the last acceptance opens that organization's workspace. "Not now" opens the workspace and lasts until sign-out or until a different role is offered. If the offers cannot be read, the workspace opens. `/me/role-invitation` and Settings are unchanged.
- **People, Everyone.** `/people` opened on the reader's classes, study groups and family only, so an administrator saw no organization people there. Everyone now also lists the people of each organization the reader may read, marked invited while their role is pending, through the existing `people-view` read. It reads the first 99 people of each organization and names any organization whose list is incomplete. The platform organization stays under Organizations.
- Sending an invitation from Add a person now refreshes the list behind it.

No API, schema, migration or Brentwood change. The screen is composed in the application from public Brentwood components, like the session-restoring frame; it is not a route page. A canonical Brentwood export for it remains open.

## Verification

- All 401 web unit tests, typecheck, lint, architecture, documentation and Brentwood checks passed locally.
- `web-browser-regression.mjs` now covers an invited registrar under Everyone, and the screen's "Not now", reload and acceptance paths. A local run against a disposable database was still in progress when this entry was written; its result is not claimed here.

## Remaining work

- Pass `verify` and `browser-regression` in CI, then release.
- Move the screen into a canonical Brentwood page export if the owner wants it in the design reference.

## References

- [Self-service role invitations](2026-12-16-self-role-invitations.md)
- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
