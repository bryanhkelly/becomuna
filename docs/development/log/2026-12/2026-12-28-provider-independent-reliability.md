# Provider-independent platform reliability

The owner directed the cross-repository reliability recommendations on main. Starting revision 4868430796425b254c7d2dbacbf7725726e2eda9.

## Meaningful changes

- Idle PostgreSQL client errors are handled without logging connection details.
- Scheduled reminders use their own timer and independent database transactions; email/push configuration and provider failure do not gate reminder execution. The standalone reminder command shares the same implementation. Production defaults to enabled, development is opt-in, and `BECOMUNA_REMINDER_DISPATCH=off` delegates to a separate scheduler.
- Accepted query updates supersede previous reads; disabled site-profile reads use a distinct query identity. Upload transfer has a bounded timeout and accepts cancellation; curriculum file upload exposes a cancel action and retains its retry identity. Aggregate activity counters measure accepted, capacity-dropped, exhausted and discarded observations without recording their identities.

## Verification

Focused API build and web typecheck passed. Twenty-five targeted API/web unit and hook tests passed, including reminder failure isolation, stale query receipt, upload cancellation and queue diagnostics. Full local suites intentionally omitted at owner request. No migration or deployed configuration changed.

## Remaining work

Existing renderer and Brentwood pins remain unchanged pending their reviewed artifacts; page-level host integration is not activated by this slice.

## References

- [Build, release and deployment](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
