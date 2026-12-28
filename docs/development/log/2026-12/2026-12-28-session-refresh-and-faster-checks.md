# Session refresh and faster checks

The owner directed these fixes on main after several releases were held up by failing or slow checks. Starting revision `f53e1c36`.

## Meaningful changes

- Signing in no longer replaces the workspace with the restoring page. The session refresh that follows sign-in now runs behind the workspace, so open menus and typed text survive it. The account contexts load before the workspace appears, and a refresh that ends after signing out or switching is ignored. This race is consistent with the `browser-regression` failure on `f53e1c36`, where the account menu closed before Settings could be chosen.
- The API integration harness applies the migrations once, to a template database named for the exact runner, manifest, wrappers and artifacts, and copies it for each suite. Every suite keeps its own database and no test changed.
- A stopping email pass again reports an empty result for each configured lane. `bde56392` had made those lanes report null, which means not configured, and failed the campaign integration test.
- The pre-push hook also runs `docs:check`, `architecture:check` and `lint` for pushes to main and `verify/` branches.

## Verification

- `apps/web/tests/session-refresh.test.tsx`: three tests pass; the first two fail without the session change.
- A template copy and a directly migrated database gave the same dump and ledger, apart from the times their rows were created.
- API integration suite, locally with the template: 107 tests in 435 seconds, against 1,884 seconds for the CI run on `21c5dd3f` on different hardware. Eight failed in that run. Six passed on rerun alone; they had shared a database server with a concurrent browser run that resets the same runtime role password. One needed the compiled database CI creates earlier and passed once it existed. One was the email pass defect above and passes with its correction.
- The complete local browser regression passed: 10 personas, 41 destinations, 193 checks. Typecheck, lint, format, architecture and documentation checks pass.

## Remaining work

- Local template databases (`becomuna_test_template_*`) stay on the developer's server after the migrations change and can be dropped at any time.

## References

- [Test architecture standard](../../../engineering/TEST-ARCHITECTURE-STANDARD.md)
- [Build, release and deployment](../../../setup/BUILD-RELEASE-DEPLOYMENT.md)
