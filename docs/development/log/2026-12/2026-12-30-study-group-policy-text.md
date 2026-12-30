# Guardians read the study group policy they agree to

Date: 2026-12-30. The product owner directed: "Do 1 and 2", where 1 is showing guardians the policy text.

## Meaningful changes

- **Migration `0253-study-group-policy-text`** stores a policy's text once, with the policy. It never changes. It adds one table and five functions and changes none.
- **A manager publishes a policy with its text** on the class page, and sees each policy, its text and how many groups use it. A group whose policy had only a name takes the first one with text, unless a guardian's permission already rests on the old one.
- **A guardian reads that text on the permission page** and agrees to exactly it. If the text is another by the time they decide, they are asked to read again. Withdrawing never depends on the text.
- **Every decision stays visible** to the guardian, with the policy it was about.
- **The API works before the migration.** Until 0253 is applied, guardians see and decide by name as before, and publishing says to try again soon.

## Verification

- Database scenarios, migration equivalence and `study-groups.test.ts` on PostgreSQL 18, with the refusals for a missing text, another text, a learner, a teacher and an outsider.
- The browser regression publishes a policy with its text and reads it back.

## Primary

The product owner authorized 0253. It was applied at 2026-12-30 05:58:12 UTC with API release `c82318fc` live, and read back: 253 rows, matching checksums, five functions open to the application role only.

## Remaining work

- A later migration withdraws the two functions that work from a name alone.

## References

- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Candidate](2026-12-29-study-group-policy-text-candidate.md)
