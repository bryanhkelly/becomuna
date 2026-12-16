# Facilities readback — canonical route activation

## Meaningful changes

Owner-directed bidirectional integration. Existing createSpace returns a persisted facility; the site settings UI cannot reload the institution's facilities because the existing list_spaces database function and repository have no registered HTTP read. Reuse those scoped read contracts and the same spaceRecord schema, bounded keyset pagination and command attribution as listSites. No new database tables or functions are required. The site settings consumer now includes a scoped, bounded persisted facilities directory, exact site filtering, name/type/capacity/status presentation and independent refetch after create. IDs select identity/scope; nextCursor drives bounded traversal. Delegated managers can read authorized rows without receiving the organization-only creation form.

## Verification

Source changes and generated-SDK journey assertions for creation/readback equality, wrong header and foreign tenant denial. Canonical OpenAPI and SDK regeneration are required before integration; the first verification run is expected to expose the exact contract drift. Do not hand-edit generated outputs. The authenticated browser scenario now exercises manager create, independent SDK readback, reload, and delegated site-leader visibility without a creation command. It has not executed successfully yet: canonical generation produced the exact OpenAPI diff (49844492376), but both contents and blob connector writes failed on the approximately 5.95 MB generated file. A git-capable checkout must run `npm ci`, `npm run build:api`, `npm run contracts:generate`, `npm run sdk:generate`, `npm run contracts:check`, and `npm run sdk:check` on this verification ref, then commit the generated artifacts and run the canonical gates. Do not change verification to accept drift. No production writes or new numbered migrations.

## Remaining work

Generate contracts and SDK, verify the new bounded site-filtered directory, refresh after create and reload and delegated scope in browser regression, and record operation/field dispositions. Verify exact candidate and integrated main. No claim of full facilities lifecycle support; editing and closing a facility remain separate gaps.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [API reconciliation acceptance](../../intake/api-reconciliation/ACCEPTANCE.md)
