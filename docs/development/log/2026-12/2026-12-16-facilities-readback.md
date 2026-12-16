# Facilities readback — canonical route activation

## Meaningful changes

Owner-directed bidirectional integration. Existing createSpace returns a persisted facility; the site settings UI cannot reload the institution's facilities because the existing list_spaces database function and repository have no registered HTTP read. Reuse those scoped read contracts and the same spaceRecord schema, bounded keyset pagination and command attribution as listSites. No new database tables or functions are required. The site settings consumer now includes a scoped, bounded persisted facilities directory, exact site filtering, name/type/capacity/status presentation and independent refetch after create. IDs select identity/scope; nextCursor drives bounded traversal. Delegated managers can read authorized rows without receiving the organization-only creation form.

## Verification

WS-INSTITUTIONAL-ADMINISTRATION-CLOSURE recovered #199 on top of #198 (2434e42). The directory replaces the temporary receipt-only warning and preserves the receipt and site identity check. Canonical API build, contracts:generate, sdk:generate, contracts:check and sdk:check passed locally. Both generated Git blobs matched their local hashes after upload. The production binding test now checks executable SDK calls by method and path, header, query and path parameter dispositions, listSpaces fields and existing reviewed request/response shapes. The authenticated regression exercises manager creation, independent readback, reload and delegated access. CI and independent acceptance remain separate.

## Remaining work

Verify integrated main and production. Facility editing and lifecycle remain owned by WS-INSTITUTIONAL-ADMINISTRATION-CLOSURE. The bounded directory warns on partial traversal. The static reconciliation test does not certify runtime field usage or cover every institutional operation.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [API reconciliation acceptance](../../intake/api-reconciliation/ACCEPTANCE.md)
