# Everyday continuity: sharing, unsaved changes, recents and remembered position

## Meaningful changes

All of these are web-only presentation changes. They add no API, migration, SDK or Brentwood change.

- **Sharing.** Class registration links can be copied and shared. This uses Brentwood `CopyLinkButton` plus the system share sheet where the browser offers one, and only for links in the active or scheduled state. A new staff invitation adds three actions: copy code, copy invitation message and share invitation. The message names the invited email address and warns against forwarding. The public event page can copy and share its own link.
- **Unsaved changes.** `OperationForm` tracks whether its draft differs from its initial values. A dirty form shows Brentwood `UnsavedChangesNotice`, which also asks before reload or close. The new `UnsavedChangesGuard` in the authenticated shell asks with `UnsavedChangesDialog` before a plain in-application link leaves the page. Draft values are never stored.
- **Recently viewed.** A new dashboard panel lists up to eight destinations on this device, per account, organization and operation. Classes (administrative and learner), events, organizations and People and access record themselves. Only a path, a label and a kind are kept. Sign-out clears the account's lists, and the panel has a Clear action.
- **Remembered position.** The selected tab on the event record, the workspace calendar range and type, the notifications filter, and the report catalog search and availability now live in the address.
- **Empty states.** These empty states now offer a next step: no staff invitations (invite staff member), no events (plan an event), no learner Classes (find a Class) and no registration links (guidance). `CollectionState` accepts an optional `emptyAction`.
- **Dates.** The remaining `toLocaleString` and `toLocaleDateString` displays now use `formatDateTime` and `formatDate`.
- **Refusals.** `requestErrorMessage` explains forbidden, unauthenticated and missing-context refusals and keeps the reference ID. `MutationNotice`, `CollectionState`, the dashboard, Class detail and events use it. The event record shows Brentwood's `restricted` state on an access refusal.
- The permanent rules are in [web composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md#everyday-continuity).

## Verification

These were run locally on the working tree, based on main `167234f`:

- Web typecheck, ESLint (`--max-warnings 0`) and Prettier.
- `architecture:check`, `brentwood:check`, `brentwood:test` and `brentwood:audit` (no violations).
- The production web build with `VITE_API_BASE_URL` set.
- The full web unit suite: 204 tests passed. New tests cover the unsaved-changes registry and link interception, the dirty notice and the stay/discard dialog, the recents bounds, path safety and account/workspace separation and sign-out clearing, URL state round trips, share and clipboard fallbacks, invitation message content, and refusal messages.

## Remaining work

- The canonical `verify` and `browser-regression` CI jobs have not run on this revision. No browser acceptance against a disposable database was performed.
- The unsaved-changes guard does not intercept Back or programmatic navigation. A data router migration (shell, coordinator-owned) would allow `useBlocker`.
- Brentwood `CopyLinkButton` accepts only HTTPS URLs, so copy is unavailable on plain-HTTP development origins. `CopyTextButton` is an application adapter over Brentwood `Button`, `Input` and `Typography`. A copy-value pattern should be proposed to Brentwood and then replace it.
- The staff event record cannot yet offer its public link, because the event read does not name the publishing website hostname.
- Recording recents on more record pages (deployments, teaching Class workspace, sites) and URL state on the remaining local filters remain incremental work.
- The shell changes in `app.tsx` (the guard mount and sign-out clearing) touch a coordinator-controlled surface and need coordinator review before merge.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Product cohesion work](../../work/PRODUCT-COHESION.md)
