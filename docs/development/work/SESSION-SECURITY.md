# WS-SESSION-SECURITY: Session security follow-ups

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md), the [web composition standard](../../engineering/WEB-APPLICATION-COMPOSITION.md) and the [notification channel standard](../../engineering/NOTIFICATION-CHANNEL-STANDARD.md). The [implementation log](../log/2026-12/2026-12-18-session-security-follow-ups.md) records the evidence. This extends capability `CAP-018`. It does not add a second session store, notification path or activity collector.

## Outcome

People are told when their account signs in on a new device, and confirm it is them before signing out other devices or erasing their activity. They can see what each sign-in did and download their recorded activity. Organization administrators can sign a person out everywhere and set an idle limit. Recorded activity is pruned daily. Anonymizing a person erases their activity.

People can name and forget their sign-in devices, and answer a new sign-in alert with "This wasn't me", which signs that device out and forgets it. Administrators see their organization's security history. Workspace page views are recorded in the person's own activity ([log](../log/2026-12/2026-12-18-account-security-devices.md)).

## Acceptance

1. Migration `0128-session-security` is on main and primary. The compiled schema apply, the equivalence check and the restricted-role integration tests pass from the compiled schema.
2. The restricted-role integration tests pass, including administrator sign-out and setting the organization policy through a resolved organization workspace.
3. The production-build browser regression covers the step-up dialog before "sign out all others".
4. Migration `0128` is applied to primary (2026-12-18). Scheduling the daily retention worker and releasing the API are separately authorized by the owner.
5. Migration `0134-account-security-devices` (id provisional) is allocated on main and lands through CI; its restricted-role integration test passes from the compiled schema. Applying it to primary is separately authorized, after the API release.
