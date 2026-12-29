# Study group policy text: unregistered candidate

Base revision: `31b601cdd14b62f559335f44d29afde230cbd554`.

## Meaningful changes

A guardian is asked to agree to a policy they can see only by name. `candidates/study-group-policy-text.sql` adds what is needed to show and record the exact text. It is not registered, allocated or applied, and no route uses it.

- A policy's text is written once with the policy, cannot be changed or deleted, and carries its SHA-256 digest. A decision names its policy, so it names one text.
- A guardian grants permission by the digest of the text they were shown. A policy that changed meanwhile is refused as a conflict, and only after the caller's authority is established. Withdrawing never needs the text.
- A policy with only a name can no longer be agreed to through the new command, and text is never added to it later. Its active groups take the next policy that has text, unless a current permission rests on the name; that permission stays until it is withdrawn.
- A manager reads back what they published. A guardian reads every decision made for their child in the class, and loses that with their authority.
- Adults still join without a guardian; that rule is not touched.

The 0242 commands that work from a name stay, so the migration only adds and can go before its API release. A later migration withdraws them once no release calls them; until then the old route still accepts agreement to a name.

There is no effective date. A policy applies to groups when it is published, and storing a date nothing enforces would mislead.

## Verification

- `candidates/study-group-policy-text-scenario.sql` passed on PostgreSQL 18, on the compiled schema and on the migrated chain through 0242. It runs in both places in `npm run db:scenarios`, inside a transaction that rolls back.
- Six deliberate faults in the candidate (digest unchecked, name accepted, agreed policy replaced, text added later, history open, text mutable) each made it fail.
- The complete `npm run db:scenarios` suite passed locally on PostgreSQL 18, with this candidate and the privileged-role candidate on both the compiled schema and the migrated chain. Documentation, architecture, migration and schema checks passed. GitHub CI has not run on this revision.
- API, SDK, browser and concurrent-session acceptance have not been written, because the routes wait for the migration.

## Remaining work

- Coordinator: allocate the next free id (0243 is claimed for study group notices and video, which this must be reconciled with), then add the table to the logical model, the wrapper and the manifest entry.
- Then the publish, list, decide and history routes with the generated SDK, the class page form with a text field, and the guardian page. Brentwood's `StudyGroupGuardianPage` accepts the text, publication date and history on its branch `claude/dreamy-cerf-pzycul`; it needs review and promotion first.

## References

- [0242 record](2026-12-28-roles-study-group-permission-and-password-upgrades.md)
- [Cross-repository corrections](2026-12-29-review-authorization-and-host-corrections.md)
- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
