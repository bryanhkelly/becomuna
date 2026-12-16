# Registration link publication acceptance preparation

Baseline `2e579a6049bd21ce58caa449fce433a0a007a4f9` (WS-ECOSYSTEM-STABILIZATION).

## Meaningful changes

Extend the existing restricted-role managed link scenario to cover scheduled,
expired, paused, resumed, revoked and foreign-owner class links. Expiration
uses an isolated fixture clock-window adjustment; no production data changes.
Add a read-only generated-SDK probe for independently supplied approved class
IDs and Go Link codes, suitable for checking SHCU's future published catalog:

```sh
node scripts/check-class-registration-links.mjs API_ORIGIN CODE EXPECTED_CLASS_ID
```

## Remaining work

This checks typed destination identity only, not catalog rendering, public
registration eligibility, enrollment, My Learning or instructor roster. No
actual SHCU identifiers, renderer release or live publication are asserted.
The existing pinned renderer is unchanged: operational actions require a
versioned contract and authorized publication binding, not arbitrary URLs.

## Verification

The first candidate browser-regression passed; verify stopped at missing development log headings. Verification of the corrected candidate remains pending. Baseline browser-regression failed
in Install Chromium (Microsoft Ubuntu repository HTTP 403), before browser
execution. No migration, production write or deployment was attempted.

## References

- [Work specification](../../work/ECOSYSTEM-STABILIZATION.md)
- [SC-03](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
