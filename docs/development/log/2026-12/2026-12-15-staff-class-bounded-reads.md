# Staff Class workspace bounded reads

## Meaningful changes

Extend the core Class workspace integration to teaching and facilitation. Use existing generated SDK cursor iteration and shared CollectionState for curriculum activities, schedule, assignments, submissions and gradebook. Bound each read to four 50-row pages; show explicit incomplete state when a cursor remains. Roster and study group selection also expose the incomplete roster warning. Preserve current authorization, existing mutation callbacks, and accepted presentation components. No new API, schema, dependency, or visual overrides.

## Verification

Baseline c805e26a7b24135f93875ed39dd60f3eb136ff38. Confirmed each of the six canonical generated read operations returns nextCursor and accepts cursor and limit. Extend existing roster component test for partial, empty and denied states. Exact canonical verify and browser-regression pending. Staff page still requires full shared Brentwood composition adoption and broader functional review.

## Remaining work

Extend real authenticated multi-page acceptance and check actual grading, roster and study group workflows. Coordinate attendance owner changes separately; no primary migration or deployment change.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)

## Learner records follow-through

After learner resume was merged at fadffc099cc5e8d87811d6ee8a7c9ddaecb4fd45, extended the same bounded collection contract to learner assignment, represented-person submission and released gradebook reads. Keep assignment and submission completeness independent; no absence of prior submissions is inferred from a partial history. Preserve existing submission, attachment and grading commands. Existing collection-state tests cover incomplete and denied reads; exact browser and full verification are required for this expanded candidate. No production changes.
