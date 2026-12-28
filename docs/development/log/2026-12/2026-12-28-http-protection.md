# Browser protection headers and honest refusal codes

Date: 2026-12-28. Issue: #93, items 4 and 6.

## Meaningful changes

- Every API answer carries a content security policy that allows nothing, `nosniff`, no framing, no referrer and strict transport security (`apps/api/src/foundation/http-protection.ts`).
- The web app sends `apps/web/public/_headers` with every file: only Becomuna may frame it, plugins and foreign base addresses are refused, types are not guessed. Cloudflare assets and Netlify read the same file.
- A request the server refuses before a route sees it keeps its status and names a stable code: `payload_too_large`, `unsupported_media_type`, `request_timeout` or `invalid_request`. Each was reported as `internal_error`.

## Verification

`http-protection.test.ts` drives the real app for each refusal and checks the headers on success and refusal. API unit tests, lint, typecheck, format, architecture and the production build passed, and the build carries `_headers`. The headers have not been observed on the deployed web host, which this environment cannot reach.

## Remaining work

- The web policy does not limit scripts, styles, images or connections yet. That needs the deployed API, file storage and video addresses, and a report-only period first.
- Not started from #93: general request limits, a review of sign-in throttling, rehashing older passwords, and separate readiness for native and external sign-in.
- The deployed headers still need checking on the live web address.

## References

- [Issue #93](https://github.com/bryanhkelly/becomuna/issues/93)
- [Build and release](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
