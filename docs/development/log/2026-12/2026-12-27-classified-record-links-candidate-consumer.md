# Classified record links and candidate consumer verification

## Meaningful changes

- Record links build typed, parameter-checked canonical path patterns from the existing explicit activity route registry. All 15 record kinds (including program and enrollment) are covered by route matching; query/record identifiers continue to be encoded once. Route classification does not confer API authorization.
- Add a read-only candidate Brentwood consumer check. It resolves the actual consumer's declared imports against the candidate package, checks the page composition catalog and runs the web TypeScript program. Missing candidate exports cannot silently resolve to the installed approved pin.

## Verification

Seven focused record route tests and targeted TypeScript check passed using the current source. The candidate resolver regression passed: the consumer compiled against its candidate export, rejected incompatible types, and did not fall back when a subpath was missing. Full repository and actual package candidate checks remain required.

## Remaining work

Integration of the exact revision, runtime package acceptance, and further consolidation of the navigation, shell and explicit route presentation policy. No package pin, renderer version registry or migration changed.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
