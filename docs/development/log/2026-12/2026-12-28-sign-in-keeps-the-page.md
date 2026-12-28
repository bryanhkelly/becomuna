# Signing in keeps the page and the keyboard focus

Date: 2026-12-28. Found while tracing an unreliable browser check.

## Meaningful changes

- The recheck right after sign-in no longer replaces the open workspace. That fix is in the [session refresh log](2026-12-28-session-refresh-and-faster-checks.md); this change adds a browser check of it.
- When the first page finished loading, the focus moved to its heading even if the person was already using a menu, which closed it. The first page now takes the focus only when nothing else has it. Moving between pages still focuses the new heading.

## Verification

The browser regression holds the session check open, opens the account menu, then requires the menu to stay open with the focus inside it. It failed on the previous page, and with only the session fixed because the focus still moved. Web typecheck and lint passed.

## Remaining work

One earlier failure while saving the dark theme (1bda3d13) is not explained by this: it follows a reload, not a sign-in.

## References

- [Web composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
