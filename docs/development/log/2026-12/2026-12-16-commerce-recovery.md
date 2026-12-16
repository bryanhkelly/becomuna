# Commerce recovery

## Meaningful changes

Added scoped webhook identity, mode checks, expected payment terms and refund readback. Mapped the existing Commerce routes.

## Verification

Nine synthetic adapter tests passed with Node 24.24.0, tsx 4.23.15 and Zod 4.6.7. Focused TypeScript 5.9.3 and ESLint 9.39.3 passed on the extracted module and test dependencies. No live calls, schema changes or generated edits. Full CI, restricted-role database, provider sandbox, browser and independent acceptance remain open.

## Remaining work

Connect trusted merchant resolution and durable transactional deduplication. Exercise retries, parallel delivery, cross-tenant denials and fulfillment recovery through the browser and restricted database role. No activation of deferred routes.

## References

Base main `2434e42d4b25cd4d2dafbc54e81f38ad5b9851a7`. [Work record](../../work/COMMERCE.md).
