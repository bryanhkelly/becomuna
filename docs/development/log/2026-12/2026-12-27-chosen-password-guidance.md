# December 27 — password rules and confirmation when accepting an invitation

Date: 2026-12-27. Product-owner directed, from a screenshot: an 11-character password on "Accept an invitation" showed only "The request could not be validated." The API requires 12 characters, and the page neither said so nor asked for a confirmation.

## Meaningful changes

- Invitation acceptance shows the password rules, asks for the password twice and reports a short or mismatched password on its field before anything is sent. This adopts the wider `AccountAccessPage` invitation contract, pinned from Brentwood `08d334e7`.
- One rule in `apps/web/src/lib/new-password.ts` serves invitation acceptance, password reset, site signup and the account password panel. The last three stated the rule but did not check it. A test compares it with the registration contract.
- The rules are a checklist beneath each field that turns green as they are met: at least 12 characters, no spaces at the start or end, and matching passwords. The product owner asked for this after the first version, which stated them as a sentence.
- When the API refuses named account entry fields, the message appears on those fields instead of the general notice. A password too short to be anyone's reports "The email or password is incorrect." at sign-in.
- Spaces around a pasted email address or invitation code are removed before sending. The code is matched by digest, so a stray space made a valid code fail.

## Verification

- Passed locally (Node 24): web tests, lint, web typecheck, web production build, and the `brentwood:check`, `brentwood:test`, `brentwood:pages` and `brentwood:audit` checks.
- The production build was driven in Chromium with stubbed API responses: a short, mismatched password sends no request and marks both fields; a refused invitation code is marked on its field.
- `web-browser-regression.mjs` now submits a short password on this page. It was not run here because it needs the disposable database.

## Remaining work

- The Brentwood archive is a local pack, not a CI integration-candidate artifact.
- CI `verify` and `browser-regression` have not run on this revision.

## References

- [Shared password rule](../../../../apps/web/src/lib/new-password.ts)
- [Its tests](../../../../apps/web/tests/new-password.test.ts)
