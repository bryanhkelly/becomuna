# APP-03 learner experience evidence

## Scope and baseline

- Assignment: `APP-03-LEARNER-EXPERIENCE.md`, executed against integrated `b1add14`.
- Delivery boundary: learner application screens only. No generated contract or client artifact was hand-edited, no API route or schema was added, and no screen accesses the database.
- Shared foundation: the concurrent APP-00 shell/session foundation owns OIDC exchange, API credential establishment, actor and represented-context switching, scoped headers, session expiry, and query invalidation.
- Presentation: the verified Brentwood tarball in `apps/web/vendor` supplies the ProductShell, PageFrame, QueryState, ContentTabs, ActionDialog, record, form, panel, notice, and status vocabulary.
- This evidence describes a working-tree implementation. It is not an acceptance claim, commit, or merge.

## Route and SDK map

| Route                               | Learner capability                                                               | Canonical operations                                                                                                                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                 | Learner dashboard and authorized highlights                                      | `getMyWorkspace`, `listDashboardHighlights`                                                                                                                                                                                                |
| `/learning`                         | Unified current/history Class list and Class navigation                          | `listLearningClasses`                                                                                                                                                                                                                      |
| `/discover`                         | Published program and deployment discovery                                       | `listPrograms`, `listDeployments`                                                                                                                                                                                                          |
| `/discover/:deploymentId`           | Deployment and native Class detail                                               | `getDeployment`                                                                                                                                                                                                                            |
| `/register/:classId`                | Registration status, seat hold, waitlist, claim, release                         | `getClassRegistration`, `holdClassSeat`, `joinClassWaitlist`, `claimClassSeat`, `releaseClassSeat`                                                                                                                                         |
| `/classes/:classId`                 | Native Class overview, pinned curriculum, server progress, schedule              | `getClassCurriculum`, `listClassCurriculumActivities`, `getClassLearningProgress`, `getClassSchedule`                                                                                                                                      |
| `/classes/:classId` Curriculum      | Resume, private notes, files, attempts, study, completion, withdrawal            | `startCourseAttempt`, `startLearnerStudy`, `recordLearnerStudyActivity`, `endLearnerStudy`, `completeLearnerActivity`, `listPrivateLessonNotes`, `savePrivateLessonNote`, `createLearnerCurriculumFileDownload`, `withdrawClassEnrollment` |
| `/classes/:classId` Assignments     | Assignment read, resource download, own submissions, canonical attachment upload | `listClassAssignments`, `listClassSubmissions`, `listLearnerAssignmentFiles`, `createLearnerAssignmentFileDownload`, `beginFileUploads`, `completeFileUpload`, `createAssignmentSubmission`                                                |
| `/classes/:classId` Assessment      | Start an exact authorized administration, list items, save responses, submit     | `startFixedAssessment`, `listFixedAssessmentItems`, `saveAssessmentResponse`, `submitFixedAssessment`                                                                                                                                      |
| `/classes/:classId` Released grades | Own released gradebook                                                           | `listAuthorizedLearnerGradebook`                                                                                                                                                                                                           |
| `/classes/:classId` Tracks          | Read and choose an available track                                               | `listInstructionalTracks`, `chooseInstructionalTrack`                                                                                                                                                                                      |

All protected reads and commands use the generated `@becomuna/sdk` client and the session-established API credential and scope headers. No browser endpoint, alternate RPC, or database bypass was introduced.

## Package disposition

| ID     | Disposition                                          | Evidence and boundary                                                                                                                                                                                                                                                                                                                                                                      |
| ------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A03-01 | Implemented                                          | Dashboard composes authorized workspace and highlights; actual learner Classes link to one native Class workspace. No metrics, tasks, or announcements are fabricated.                                                                                                                                                                                                                     |
| A03-02 | Implemented with backend gap                         | My Learning uses bounded `listLearningClasses` pages and preserves returned status/history records. Class progress is loaded on the Class page. A unified My Learning composition and an attempt/history projection are not present in the accepted SDK, so the app does not recreate one or invent a timeline.                                                                            |
| A03-03 | Partial, blocked at policy/entitlement boundaries    | Discovery and registration are real. Hold, waitlist, claim, release, and withdrawal use canonical commands. `getClassRegistration` does not expose the required exact `consentVersion` and `consentDigest`; the UI therefore does not collect a substitute policy. Entitlement checkout remains APP-07 owned.                                                                              |
| A03-04 | Implemented                                          | One Class workspace uses pinned curriculum, ordered activities, progress, schedule, assignments, grades, tracks, notes, and explicit actions for the same Class identity. No Section or parallel noncredit store is introduced.                                                                                                                                                            |
| A03-05 | Implemented for file access; media metadata blocked  | Resource and assignment downloads request a fresh short-lived URL after activation and are not cached. Canonical attachment upload follows begin, signed upload, completion, and submission. The activity projection does not expose asset content type or caption metadata, so the client does not pretend a generic asset is playable video or invent captions for `InstructionalMedia`. |
| A03-06 | Implemented                                          | Course attempt, study start, explicit completed event, completion, refresh, and study end call accepted operations. Resume is the next incomplete returned activity, not playback position. Browser time is never presented as verified learning time.                                                                                                                                     |
| A03-07 | Implemented                                          | Private notes retain their draft on save failure and use expected revision. Track choice is available only when the server marks learner choice enabled.                                                                                                                                                                                                                                   |
| A03-08 | Implemented                                          | Published assignment text, due time, owned submission state, canonical resources, and response/file submission are present. The UI never derives release, grading, or state locally.                                                                                                                                                                                                       |
| A03-09 | Partial, blocked at administration discovery/results | An exact authorized administration ID can start an attempt; prompts, saved revisions, responses, and submit use the generated contract. No learner administration-list, replay/retake, accommodation, or released-result operation exists, so none is invented.                                                                                                                            |
| A03-10 | Implemented for accepted projections                 | Released own gradebook, zero-versus-missing distinction, server progress, and server completion counts are shown. Academic credit, transcript, certificate, and credential issuance remain separate owners.                                                                                                                                                                                |
| A03-11 | Schedule implemented; companion blocked              | Authorized schedule is rendered. No accepted learner pairing, participant-response, durable reconnect, or session controller projection is available to this client. Attendance, provider presence, synchronized playback, and facilitator controls are not asserted.                                                                                                                      |
| A03-12 | Blocked by owner contracts                           | Supported learner messaging, discussions, support, groups, watches, and credentials are not exposed as accepted learner operations. No placeholder thread or action was created.                                                                                                                                                                                                           |

## Verification

Run at the integrated working tree:

```text
npm run typecheck -w @becomuna/web     passed
npm test -w @becomuna/web             3 passed
npx eslint apps/web/src apps/web/tests --max-warnings 0   passed
npm run build -w @becomuna/web         passed, 2127 modules transformed
npx tsx --test apps/api/tests/learning-pagination.test.ts   2 passed
```

The learner semantic tests verify that resume selects the first authoritative incomplete activity and that released score `0` remains distinct from no released grade. The sign-in shell was render-checked at 320px and desktop widths with no horizontal overflow.

After the APP-03 gate passed, a concurrent session added `staff-class-workspace-page.tsx`. A later workspace-wide typecheck reports five errors in that staff-owned file; the learner-owned files remain linted, tested, and production-build clean. Those parallel staff errors were not changed as part of APP-03.

## Acceptance blockers

The existing disposable persisted-readback suites were attempted but could not run in this environment:

```text
apps/api/tests/integration/learning-journeys.test.ts
Error: BECOMUNA_ADMIN_URL is required for the WS-04 journey.

apps/api/tests/integration/programs-enrollment.test.ts
Error: the test assumes `sudo -u postgres`, which is unavailable on this Windows host.
```

The approved API/database target and activated native synthetic sessions were not available in this execution. APP-00 authentication is not an external-provider gate; static completion and build verification still do not substitute for the required end-to-end tests.

Backend and owner handoffs, with exact expected behavior:

1. **JOINT-03 / registration owner**: expose an authorized learner consent-policy projection containing the exact `consentVersion`, canonical consent text or representation, and SHA-256 `consentDigest` for `acceptEnrollmentConsent`. It must preserve represented-person authority and reject self-granted guardian/minor consent.
2. **API-02 / learning owner**: add a learner administration discovery/result projection for fixed assessments, including state, eligibility, closed/replay/revision policy, grant context, and independently released result semantics. Existing `listFixedAssessmentItems` cannot discover a learner administration safely from the Class route.
3. **APP-04 / JOINT-03**: provide accepted learner pairing, current-session state, released facilitated activity, response receipt, reconnect, closure, and revocation projections before Classroom Connect is activated.
4. **File/media owner**: expose authorized curriculum asset metadata (content type, captions, rendition, and availability) so the Brentwood `InstructionalMedia` component can activate only a supported source. The current activity response exposes asset IDs only.
5. **APP-07**: provide the real checkout/benefit/license route for `entitlementRequired` Classes. APP-03 intentionally leaves payment off the Class mutation path.
6. **APP-00 / environment owner**: provide the approved API/database runtime and centrally activated native learner/teacher/registrar/guardian personas. Downstream verification does not require OIDC or external identity-provider configuration.

## Deferred capabilities

No capability is declared complete for live external meetings, meeting credentials, synchronized playback, provider attendance, facilitator powers, messaging, discussions, study groups, support actions, watches, credentials, AI, guardian workflows, unofficial certificates, or academic credit award. The capability register remains authoritative for these items.
