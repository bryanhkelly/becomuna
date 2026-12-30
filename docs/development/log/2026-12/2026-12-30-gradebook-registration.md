# Gradebook categories and rubrics registered

Date: 2026-12-30. On the gradebook branch, after merging main at `3aa4f217`, which reserves 0262.

## Meaningful changes

- `0259-gradebook-categories` and `0260-gradebook-rubrics` are registered after `0258-school-office-front-desk`, with their columns in the logical model and their scenarios in the ordered suite.
- 0259 adds its column only when it is missing, because the schema compiled from the model already has it. Migration equivalence found this. The published-work candidate has the same correction.
- `0262-gradebook-published-work` is reserved on main and stays an unregistered candidate until `0261-credential-verification` is registered.

## Verification

- The database scenarios, with migration equivalence, pass on the branch as registered.
- With the published-work candidate added in a scratch copy: 30 API integration tests (gradebook, learning journeys, family self-service, school office), the ordered scenarios through the gradebook ones, and the gradebook browser journey pass.
- API unit 463 and web unit 650 pass, with typecheck, lint, format, documentation, migration, architecture, contract and Brentwood checks.

## Limitations

- On the branch itself, tests that use published work fail until 0262 is registered.
- The other browser journeys and the GitHub checks have not run on this branch.
- Nothing is applied to primary.

## Remaining work

- Register 0262 after 0261.
- Merge to main and apply 0259, 0260 and 0262 to primary, each with separate owner authorization, before the API release that uses them.

## References

- [Gradebook work record](../../work/GRADEBOOK.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
