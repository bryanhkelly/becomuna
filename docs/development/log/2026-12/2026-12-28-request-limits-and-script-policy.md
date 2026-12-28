# Request limits and the web script policy

Date: 2026-12-28. Issue #93, items 3 and 4.

## Meaningful changes

- Every API request except health checks and signed provider messages counts toward a limit for its session, or for its network address when it has no working session. Over the limit the answer is 429 `rate_limited` with `Retry-After`, which browsers may read.
- A credential sent to a route that is open to everyone is ignored, because such a route answers whatever is sent.
- The web app now runs script files from its own address only: nothing inline, evaluated or loaded from elsewhere. The built app has one entry script and needs no exception. The preview server sends the headers production sends, so the whole browser regression runs under them, and a blocked script fails it.
- No database change. [API conventions](../../../api/foundation/API-CONVENTIONS.md) states the limits.

## Verification

- `request-limits.test.ts`: a shared address, guessed credentials, a credential sent to an open route, `Retry-After`, and the unlimited paths.
- All 49 API integration files and the whole browser regression passed with the default limits on.
- The whole browser regression passed again under the script policy.

## Remaining work

- Limits are held by each process. A shared count is needed only if the API runs several instances and this proves too loose.
- Where the app may connect, and where images and media come from, is not restricted: those hosts depend on the deployment (API, storage, LiveKit).
- A script that the web host adds by itself, such as Cloudflare Web Analytics, is blocked. Turning that on needs its address in `apps/web/public/_headers`.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md): `TRUST_PROXY` decides which address a request came from.
