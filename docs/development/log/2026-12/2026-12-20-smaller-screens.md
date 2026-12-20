# December 20, 2026 — Smaller web consumers for existing APIs

Branch `claude/ui-smaller` from main `9a1c44a0`. The product owner asked for web screens for API operations that had no web consumer, without API or database changes, built into the hubs people already use.

## Meaningful changes

- **Study group posts and policy (class workspace).** A selected study group now shows a "Group posts" board under its conversation. Members of an active group post. A facilitator (`canManage`) hides a post with a reason, and hidden posts never show their text. A facilitator who also holds `manage_organization` can bind the guardian participation consent scope to an active group. `StudyGroupCollaboration` (`components/study-group-posts.tsx`) replaces the conversation element in `study-groups-panel.tsx`, which shrank from 998 to 994 lines.
- **Metric governance (Intelligence, executive scorecard report).** Below the scorecard, people who hold a reporting permission see "Metric governance":
  - open an observation from the scorecard's captured measures, or by its identifier;
  - read its status and review state;
  - prepare a review, record an independent decision and revoke it;
  - propose source coverage for it;
  - capture a new observation from the metric catalog for a UTC month, across all eligible reporting grants or for one owned scope;
  - decide a coverage proposal by its reference.

  Each control is gated on the matching permission: `reporting_capture`, `reporting_prepare`, `reporting_review`, `reporting_read_status`, `reporting_revoke`, `reporting_coverage_prepare` or `reporting_coverage_review`. Metric labels moved to `lib/reporting-governance.ts`, so the scorecard and governance use the same names.

- **Prospects and recruitment lists (Campaigns).** Under the organization's campaign directory, `manage_organization` holders see:
  - the consented prospect directory, with names linking to each person record;
  - "Add a prospect" with the person selector and a verified email;
  - "Recruitment lists", which creates lists and adds prospects to them.
- **Gradebook sharing (person record, Learning tab).** For a learner record the viewer manages, "Gradebook sharing" grants an active teacher assignment read or write access to the learner's gradebook in one active class placement, until a chosen date. The grant records an attestation and a duty evidence document version. Grants made in the session can be revoked with a reason.
- **Professional profile publication (My professional profile).** The page now uses the Brentwood `record` presentation, with Overview, Edit and Publication tabs (`?tab=`). The Publication tab resolves a site website from its public address and records explicit consent to publish the saved version there. Consent given in the session can be withdrawn.
- **Class calendar export.** "Add schedule to calendar" in the learner class workspace's Schedule tab and in the staff class workspace header downloads the class schedule through the SDK `exportClassCalendar`. My Calendar already exported its views through `exportCalendar`. `saveCalendarFile` is now the shared download helper.

## Verification

- `cd apps/web && npx tsc -p tsconfig.json --noEmit`: passed.
- `npx eslint apps/web --max-warnings 0`: passed.
- `npx prettier --check apps/web docs`: passed.
- `npx tsx --test tests/study-group-posts.test.ts tests/reporting-governance.test.ts tests/recruitment-and-sharing.test.ts`: 8 tests passed.
- `npm run architecture:check`: 19 debt entries, unchanged.
- `npm run brentwood:check` and `npm run brentwood:pages`: passed.
- `npm run docs:check`: passed.
- Browser regression and integration tests were not run (shared ports and database).

## Remaining work

API gaps. Each is a missing read, so each list is limited to records created in the current page session or entered by reference:

- No read of recruitment lists or their members.
- No read of learner gradebook grants.
- No read of a person's professional profile publication consents or the websites that list contributors. A website must be published to be found by its address. Republishing to a website that already shows the profile, from a fresh page, is refused because `expectedConsentId` is unknown.
- No read of reporting coverage proposals, reviews or observations by organization. Observations come from the scorecard month. Coverage proposals are decided by a shared reference.
- No read for reporting scope identifiers or study group participation consent scopes, and no command that creates a consent scope. Direct captures and policy binding take an identifier.
- No read of restricted document versions. Gradebook grants and coverage proposals take an evidence version identifier.
- Campaign recipients cannot be created from a recruitment list. There is no endpoint, so lists do not yet feed campaign delivery.
- The person record does not show prospect status. Recruitment links only from prospect to person.

Browser scenario for the coordinator to add, if seeded data allows it: a learner opens a class workspace, goes to Study groups, opens a group, posts in "Group posts" and sees the post. The facilitator then hides it with a reason, and the learner sees "Post hidden by a facilitator."

## References

- Brentwood reference:
  - `apps/reference/class-discussion-threads.tsx` (moderation reason, hidden post wording);
  - `community-cards.tsx`;
  - `reporting-operations-routes.tsx`, `reporting-state.ts` and `organization-reporting.ts` (no governance workflow; the scorecard wording was reused);
  - `outreach.tsx` and `campaigns.tsx`;
  - `profile-routes.tsx` with `src/reference/fixtures/professional-profile-page-example.tsx` (record presentation with a Publication tab);
  - `calendar.tsx` and `personal-account.tsx`.
- CAN OS `e8a513c`:
  - `src/modules/study-groups/canonical-moderation.functions.ts` (post and moderation workflow);
  - `src/components/groups/`;
  - `src/components/admissions/PublicInterestInbox.tsx` (prospect intake);
  - `src/modules/reporting/` (no metric review analog).
- Becomuna: `docs/api/workstreams/ws-09a/HANDOFF.md` (review and coverage governance), `docs/development/work/CALENDAR.md`.
