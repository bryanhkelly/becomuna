# Landing all work in flight

Date: 2026-12-30. The product owner directed one session to land every open branch on main in each repository, apply the migrations to primary and manage the other agents. The owner paused detailed checks and verification for this work; a fuller review follows.

## Meaningful changes

- **First release.** Certificates and badges (0261), and the gradebook category and rubric tables (0259, 0260).
- **Second release.**
  - Gradebook corrections and comments on published work (0262).
  - Grade averages and academic standing (0263).
  - Admission questions and references (0264).
  - School office records, year-end rollover, student care records, attendance letters and exit codes (0265 to 0268).
  - Search across records from the page finder (0269).
  - Online class join and learner record sharing (0270). No screen uses it yet.
  - Learner 360 and Teacher 360.
  - The Brentwood `6a02152f` pack, with record choices in place of typed references.
  - Conversation read receipts are sent one at a time.
- **Candidates that stay unregistered.** Recent message history, and the graduation confirmation version. Activating the second would mark every existing graduation confirmation invalid and needs API and screen work, so it waits for the owner.
- **Corrections found while landing.**
  - The organization logo index was missing from the logical model, and the schema check did not expect the index and triggers of 0261.
  - The four public badge reads had no access policy in the component registry.
  - Refusal tests were missing for organization logos, published work, record search and ending a record share. The learner check on logos passed only because its key was too short to be valid.
  - The browser scripts read the new Brentwood wording.

## Verification

- Each slice was committed with `migrations:check`, `docs:check` and a clean compile. The combined tree passed typecheck, unit tests, the schema check and selected API integration tests locally. The full integration and browser suites were left to GitHub.
- GitHub `verify` and `browser-regression` results belong to the exact revision on main. Read them there.

## Limitations

- Nobody has reviewed the merged features together as a user would.
- Office staff who are not on a child's room duty see an empty pickup list. The lists are readable only by staff assigned to the room, and the form no longer accepts a typed reference.
- A campaign cannot be sent to one person from the screen, because no read lists its recipients.
- Badge signing needs `BECOMUNA_BADGE_SIGNING_KEYS` where the API runs.

## Primary migrations and follow-up fixes

- 0262 to 0270 were applied to primary `becomuna_v1` between 15:16 and 16:48 UTC with API release `859d52069` live, as the product owner authorized. The ledger was read back at 270 rows with checksums that match the manifest. Render readiness answered ready afterwards.
- GitHub `verify` and `browser-regression` failed on `d465dc0b3`. The first was a mistyped closing quote in the recent message history scenario; the scenario suite passes locally with it fixed.
- The second timed out accepting late work in the gradebook journey. The database accepted the reopening, but the outstanding work list never excluded work a teacher had reopened, so the item stayed. The step had passed before only by catching the list while its loading message replaced it. Migration `0271-reopened-work-is-not-outstanding` applies the rule automatic missing work already uses: the item leaves the list, and returns if the new time passes with nothing submitted.
- The next step to run to the end showed that a registrar opening a learner's page got "The resource was not found" in place of the issued transcripts. Since 0246, naming a learner sent every reader down the guardian check. Staff who hold `read_academic_record` in the program they have selected now go straight to the database rule, which already allowed them; guardian reads are unchanged. Report card grades had the same fault and the same fix.
- Messages and other pages could keep showing old lists. When a person moved to another view before their save was accepted, the shared save helper dropped the list refresh along with the feedback. The refresh now always runs in the same signed-in session, and read receipts do the same. It showed as an intermittent browser failure: a flagged conversation was stored but never reached Follow up.
- A learner who handed in reopened late work was told it was past due and to ask the teacher. Handing in closes the reopening, which removed the form and its confirmation with it. The confirmation now stays. GitHub's `browser-regression` on `3d9399c19` caught it; the earlier check passed only when it saw the message before the form closed.
- The credential journey still waited for the confirmation wording that the plain-language pass replaced on December 26.
- The full browser suite passes locally with these changes.
- `verify` failed on `d0213b41c` because the application references test did not grant the email role its fresh database needs. Primary already has that grant.

## Remaining work

- Apply 0271 to primary after the API release that carries it is live, and record it.
- Confirm the API and web app run the final revision once both GitHub checks pass.
- Give the product owner the list of superseded branches, with reasons, before any is deleted.
- Review the merged features together, as the owner asked for once everything is in.

## References

- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
