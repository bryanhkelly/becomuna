# Isolated Brentwood candidate compatibility

Owner-directed cross-repository candidate coordination, without changing the production pin.

## Meaningful changes

- The read-only candidate consumer checker resolves candidate-declared bare dependencies against the actual Becomuna consumer, not the candidate build checkout or an unrelated temporary archive extraction directory.
- Relative candidate declarations remain candidate-relative; missing Brentwood exports still never fall back to the installed pin.

## Verification

- Both targeted checker tests passed, including a separate archive and consumer dependency tree. Lint and format passed.
- Built and locally packed Brentwood `967336cea58322ef048ac1116c0c9e42cffa42c5`: SHA-256 `dd73275765185d931c6bcabed23a15c80a65f15d8fef41d4395542110ae9c93b`. The exact extracted 602-file archive passed the read-only Becomuna consumer declaration and page export check after this correction. No real vendor files, lockfiles or package approval changed.
- The Brentwood size check remains red (whole library 193.4/150 kB, domain 96.3/68 kB, analytics 78.3/63 kB gzip). No CI candidate acceptance or browser acceptance is claimed.

## Remaining work

- Resolve the size gates without relaxing them and obtain independent visual and accessibility review, exact CI provenance and explicit owner approval before promotion.

## References

- [Candidate declaration resolver](../../../../scripts/brentwood-candidate.mjs)
- [Candidate consumer checker](../../../../scripts/check-brentwood-candidate.mjs)
- [Focused resolver tests](../../../../scripts/brentwood-candidate.test.mjs)
