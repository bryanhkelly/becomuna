# Account recovery production transport triage

## Meaningful changes

WS-ECOSYSTEM-STABILIZATION, owner-directed correction. Baseline
`45d373d8e8cbbbd460adc5d6fc0531e064e8d9d6`. Commits
`6affbb1cf595ba1437086103b83788c076493ac6`,
`76c7590ae6b141bc003f1152b217aba88410fc91`,
`bbb09c3d2f8bc6fd4c6c6e631e1837a45eb3c92a` and
`0fc37e201e2392a874527b4f5d0fc13566d694ed` add read-only live
recovery preflight verification, actionable browser transport feedback,
allowed/denied-origin regression coverage and production configuration
instructions. No new route, migration, SDK contract or authorization change.

## Verification and blockers

Render reported the baseline revision live. The service environment key
inventory contained CORS_ORIGINS and AUTH_EMAIL_CODE_SECRET but not
AUTH_EMAIL_FROM or RESEND_API_KEY; linked environment groups are not
covered by that inventory. The actual allowlist values and effective
email configuration could not be read. Direct live HTTP probes from the
execution environment failed DNS resolution. The reported browser
transport error therefore has not been conclusively reproduced.
Netlify's published artifact was older than the recovery implementation;
the precise affected web host was not established.

GitHub accepted the commits on main; full CI, independent review,
deployment, live browser preflight and email delivery/redemption remain
unverified. No production secrets, database records or CORS configuration
were changed. Do not treat this as closure of the reported issue.

## Remaining acceptance

Verify the exact deployed web origin and API binding; correct the
explicit origin allowlist without widening trust. Confirm the coordinated
native email challenge migration and configure a verified sender and
server-side provider credentials. Verify a real authorized account can
request and redeem a code, reset its password, invalidate previous
sessions and sign in again.

## References

- [Deployment standard](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
- [Authentication contract](../../../application/APP-00-AUTHENTICATION-CONTRACT.md)
- [Native email recovery](2026-12-15-native-email-recovery.md)
