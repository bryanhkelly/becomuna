# Enforced download budgets, and video loaded only on joining

Date: 2026-12-28. Issue: #95, bundle budgets.

## Meaningful changes

- `npm run release:bundle` fails the build when the compressed first download, or what opening one lazy part adds, exceeds its limit in `scripts/bundle-budget.mjs`. It only reported sizes before, per file, which hid shared dependencies. An exception for a part that no longer exists also fails.
- Four pages downloaded the whole live video client when opened, because one file imported its constants. It now imports types only, and the client loads when someone joins a room.

Compressed bytes added by opening each page:

| Page                    | Before  | After  |
| ----------------------- | ------- | ------ |
| Facilitator session     | 245,680 | 85,852 |
| Class workspace         | 242,925 | 83,100 |
| Organization event      | 196,227 | 36,393 |
| Personal calendar event | 185,951 | 26,109 |

The first download is 206,662 bytes of JavaScript (limit 250,000) and 24,430 of CSS (limit 30,000). Every other part is under 150,000 except the video client itself: 159,764, limit 175,000.

## Verification

Budget unit tests, web unit tests, typecheck, lint and the production build passed locally. Joining a room against a real LiveKit project is still unverified (#212).

## Remaining work

From #95: automated accessibility checks, the operation-to-evidence inventory, reporting lifecycle acceptance and the Brentwood promotion procedure.

## References

- [Issue #95](https://github.com/bryanhkelly/becomuna/issues/95)
- [Build and release](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
