# Guardian registration acceptance

Date: 2026-12-21. The product owner assigned it, asking for: "Guardian registering a child, required consent, capacity races, waitlist, recovering after an interrupted request, and the right result after refresh." (WS-REGISTRATION.)

## Meaningful changes

### API scenario

The scenario is in `apps/api/tests/integration/programs-enrollment.test.ts`. It runs on a disposable database, through the canonical API and the restricted runtime role. Guardian `guardian-a` registers her dependent Una in a Class that staff placed with open registration, one seat and a required consent policy.

- **Readback before anything is recorded.** The policy's digest comes back with no current consent.
- **Someone she does not represent.** Holding a seat for Uma is refused, and no waitlist row is written.
- **Consent required.** Una's seat is held, but claiming it without consent is refused with `invalid_precondition`, and no enrollment exists.
- **Consent recorded.** The guardian records the consent. A retry with the same key (a lost response) returns the same consent.
- **Claim and lost response.** The claim enrolls Una. A retry with the same key returns the same enrollment. The same key with another credit mode is refused, and exactly one enrollment exists.
- **Readback after refresh.** After signing in again (a refresh), the readback shows the consent and the active placement. Another family cannot read Una's registration.
- **Capacity race.** On a one-seat Class, the guardian (for Una) and Uma's own session enroll at the same moment. Exactly one succeeds, and the Class holds one active enrollment. The other joins the waitlist and reads `waiting`.
- **Waitlist promotion.** The winner withdraws, and the waiting learner is offered the seat (`offered`). Claiming it enrolls them, and the Class still holds exactly one active enrollment.

### Browser regression

The flow is in `scripts/web-browser-regression.mjs`, on the fixture `packages/database/schema/fixtures/registration_guardian_browser.sql`. It runs on the production build. Ruth Guardian (persona `guardian`) registers her child Mila Harbor at `/register/:classId`.

- **Consent first.** In "Family clay studio", registration stays disabled until she accepts and records the consent.
- **Lost response.** The first "Register now" reaches the server, but its response is dropped. The page reports that the change was not saved.
- **Retry.** The retry sends the same idempotency key, and the server replays the enrollment. The database holds exactly one enrollment.
- **Reload.** A reload reads back the consent and the active enrollment. Screenshots are taken at 390 and 1440 wide.
- **Waitlist.** "Family robotics" is full. Mila joins the waitlist, which is persisted as `waiting`. After a reload, the waitlist is no longer offered.

## Verification

- **Locally:** the API typecheck passes, ESLint passes on both changed files, and the browser script passes a syntax check.
- **Not run locally:** this machine has no PostgreSQL or Playwright browser. The scenarios run only in CI, through `verify` (integration) and `browser-regression`. The CI result of the revision that lands this is the evidence; it is not recorded here.

## Remaining work

- Self registration (a learner registering themself), the consent revocation path and an expired-hold recovery are covered by the existing integrity and enrollment tests, not repeated here.
- Independent acceptance has not been recorded.
- Confirm both CI jobs pass on the revision that lands this.

## References

- [Registration work](../../work/REGISTRATION.md)
- [Integration test](../../../../apps/api/tests/integration/programs-enrollment.test.ts)
- [Browser regression](../../../../scripts/web-browser-regression.mjs)
- [Browser fixture](../../../../packages/database/schema/fixtures/registration_guardian_browser.sql)
