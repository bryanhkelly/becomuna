# Person-to-enrollment handoffs

[WS-PEOPLE-LIFECYCLE-360](../../work/PEOPLE-LIFECYCLE-360.md). The product owner directed the next development round to start with People and Institutional Administration.

## Change

The `Admit or enroll` link on the person record, and equivalent class and site-program handoffs, already preselect form drafts, but the staff enrollment table ignored the selection. The existing authenticated staff class-enrollments read (migration 0215) supplies the person, class and deployment identities and their display names. The Enrollment route now applies the intersection of those exact identities to the authorized collection before projecting it into the pinned Brentwood EnrollmentOperationsPage. It traverses the SDK's bounded, abortable collection instead of filtering an arbitrary page. Incomplete results are explicitly described; when there is no match in an incomplete collection the view does not claim there are no enrollments. Clearing a handoff restores the unfiltered paged list. Changing the URL selection resets the forms and paging, even within one workspace. The personal and represented-learner list is unchanged.

No API, database, migration, package pin, new route, or template changes. API authorization remains authoritative. A true server-side staff filter would require a separately coordinated contract and migration; this slice does not claim completeness beyond the SDK's bounded collection.

## Verification

- Five focused enrollment projection tests pass locally, including two learners with the same name, exact ID matching, intersecting selections and no match.
- Focused ESLint and Prettier formatting pass for the modified web code. The browser script passes syntax check and focused ESLint.
- A full local web typecheck used a prior checkout and installed Brentwood archive; it failed on pre-existing messaging exports missing from that archive, not the modified enrollment files. Exact-revision typecheck is therefore deferred to CI.
- Extended the established disposable age-exception enrollment browser journey: the registrar follows the newly enrolled learner's actual person-record link, checks the selected learner's table, reloads and clears the selection. The first candidate (`3e175f79`, Actions run 52665254291) reached the new handoff but timed out on the raw UUID URL comparison. The browser uses display-friendly resource segments; the corrected assertion uses the runner's existing `appPath` and `recordId` decoders and still requires the exact learner identity. Exact-revision CI and independent acceptance remain outstanding.
- Main baseline inspected: `a60195755f91ddf67661875d6bf4bf2dc1df4423`. No changes to the production database.

## Next

Connect the Registrar's placement table to the staff-scoped enrollment read, with a Brentwood contract and copy that accurately distinguish staff placements from personal/guardian records. Review the teacher/class staffing handoffs and person-record secondary-read feedback in subsequent slices.
