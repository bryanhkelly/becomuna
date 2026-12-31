# Ask: the screens

Every signed-in adult can ask from any page, beside their work or on a page of its own. Platform administrators choose the AI provider on a settings page. This follows [the Ask API](2026-12-31-ask-api.md).

## Meaningful changes

- **Ask button and side panel.** The button is in the shell's header; the panel opens in the shell's own dock. `/ask` shows the same conversation. Changing pages, or closing the panel, does not stop a question being answered.
- **Records open where they are worked on.** An answer lists the records it used, each once, with the page that already owns it. A note says when something could not be read or was read only in part.
- **Lost connections.** "Ask again" repeats the same request, so a question is answered once. A question that was refused goes back into the message box. One that failed for good is asked as a new question.
- **Who is offered it.** A known minor sees no button and gets a plain reason on `/ask`. Someone with no birth date on file is asked for it once.
- **Ask settings.** `/platform/ask` needs `manage_ask_settings` and is in the platform administrator's menu.
- `/ask` and `/platform/ask` are restricted in the activity policy, as notifications are.

## Verification

- Web tests: `ask.test.tsx` covers the shared conversation, a lost and a refused question, a final failure, a report, a minor, a missing birth date and a settings change. The whole web suite, typecheck, lint, `features:check`, `architecture:check`, `brentwood:check`, `brentwood:audit` and `brentwood:pages` pass against Brentwood `e862717f`, installed locally.
- The running web application was looked at in Chromium at 1440 and 390 pixels wide with canned API answers. There were no page errors or horizontal overflow, and focus returns to the Ask button when the panel closes.

## Remaining work

- The approved Brentwood pin is unchanged. Until Brentwood `e862717f` or later is promoted, this revision does not typecheck from a clean install.
- The screens have not run against the real API in a browser, and no live provider has been called.
- `browser-regression` has not run. It has no Ask journey yet.
- The register entry for `0313`, `STATE.json` and the merge wait for the integration owner.

## References

- [AI execution contracts](../../../engineering/AI-EXECUTION.md#ask)
- [Web composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
