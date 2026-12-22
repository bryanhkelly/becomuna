# Review fixes: shared sign-in limit, facilitator plan, class pages, server error logs, Safari files, push endpoints

Date: 2026-12-22. Product owner asked for the expert review's code fixes (items 1, 2, 3, 8, 14 and 16), worked on main.

## Meaningful changes

- **Per-address sign-in limits are per client again.** Fastify was created without `trustProxy`, so `request.ip` was the hosting proxy and the per-address buckets for login, code requests, sign-up and invitation acceptance were one bucket for everyone: five failures anywhere locked every user out for 15 minutes. `TRUST_PROXY` (hop count or addresses/CIDRs) now sets it; unset it trusts one hop on Render (`RENDER=true`) and none elsewhere. A hop count trusts only the nearest proxies, so a client cannot choose its address by prefixing `X-Forwarded-For`.
- **Facilitators can open a live run on a fresh load.** The session activity plan was cached as `null` under a key that did not include the gate that depends on the session read, so the saved plan never loaded and Open stayed disabled. The gate is now part of the plan and rehearsal keys.
- **Class record and learner class page no longer share a cache key.** They stored different shapes under `${scope}:class:${classId}`; moving between them threw.
- **Server errors are logged.** A failure inside a database transaction that becomes a generic 500 keeps the original as its `cause`; the error handler logs it (type, SQLSTATE, message, stack, never database detail fields) with the correlation id. Clients still see only the generic message.
- **Files open on Safari and iPads.** Curriculum resources and submission attachments opened their tab after an API call, which Safari blocks silently. `openInNewTab` opens the tab within the click and navigates it once the link arrives; failures close the tab and are reported (the curriculum panel had no error report at all).
- **Push subscriptions accept only browser push services.** Any https endpoint was accepted and posted to by the dispatch worker, whose result the person can read back: internal network probing. Saving now requires an FCM, Mozilla, Apple or Windows push host on port 443; the transport answers "gone" for an older stored endpoint outside them, which removes it.

## Verification

- API unit tests 389/390: the FFmpeg derivative test needs FFmpeg, not installed locally. New tests cover proxy trust (Render default, hop counts, address lists, spoofed prefixes), the kept cause of a server error, and push endpoint hosts.
- Web tests 375/375; typecheck; ESLint on API and web; Prettier on changed files.

## Remaining work

- Set `TRUST_PROXY=2` on the API if a proxying CDN sits in front of Render.
- The rest of the review (recording cutoff, attendance dates, payouts, seat holds, outside refunds, recording start, logged tokens, lists cut off at 99, email sign-in configuration) follows separately.

## References

- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
- [Review fixes: requirements loop, Discover, public program page](2026-12-22-review-fixes.md)
