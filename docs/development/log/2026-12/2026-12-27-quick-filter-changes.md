# Quick filter changes are all kept

Date: 2026-12-27 UTC. Product owner directed, December 27: "And fix the filter bug".

## Meaningful changes

Changing two filters quickly could drop the first one. The router draws a new address shortly after it changes, and the shared filter hooks in `apps/web/src/lib/url-state.ts` started each change from the drawn address. They now start from the router's current one. Every page that uses `useUrlChoice` or `useUrlText` gets the fix.

The same fault made the attendance filter check in `scripts/web-browser-regression.mjs` time out now and then.

## Verification

- A new test in `apps/web/tests/url-state.test.tsx` changes three filters before the page redraws, through the application's own router. It fails without the change, keeping only the last filter, and passes with it.

## Remaining work

- None.

## References

- [Web composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
