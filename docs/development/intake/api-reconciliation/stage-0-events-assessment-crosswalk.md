# Stage 0 — event, registration, assessment and external resource reconciliation

Reviewed Becomuna main `105cb6b4fc0f070928aa1ed00df017264bfa5c05`, OpenAPI blob `691ac931a5e0b4a8ce77fe7c68b54bf12afceb9f`. Brentwood reference source blobs: `apps/reference/event-state.ts` `0497250b4a7a6c7a415afefb03940fa44a764414`, `apps/reference/assessment-state.ts` `ab250bc466cae3403465856b629f2fc0c64cbc5c`. Source and registered operation inspection only; no claim of restricted readback or runtime acceptance.

| Reference interaction | Canonical contract / proposed disposition | Acceptance dependency |
| --- | --- | --- |
| Event create/edit/publish (event-state:212–280) | Extend existing calendar/event publication model; listMyEvents and createLaunchInterestEvent are not generic organizer commands | Organizer authority, publication audience, immutable history, no implicit class enrollment |
| Reschedule and room conflict (212–280) | Reconcile native calendar and resource scheduling; no registered generic event reschedule identified | Atomic reservation, stale revision, DST, cancellation and downstream calendar identity |
| Register/withdraw/promote waitlist (280–325) | Reconcile event participant lifecycle; native class enrollment commands are not interchangeable with community event registration | Concurrent last place, stable retry, promotion, own registration only |
| Start/complete/cancel (325–350) | Extend owning event lifecycle, not instructional attendance | Authorized lifecycle and cancellation evidence; record participant status before completion |
| Attendance/feedback/followup (325–373) | Reconcile event participation/feedback and canonical communications; no generic event feedback operation identified | Participant/organizer authority, evidence, consent and no false external delivery |
| Class registration | Recover getClassRegistration, setClassRegistration, getClassRegistrationReadback, publishRegistrationConsentPolicy, acceptEnrollmentConsent, enrollInClass, joinClassWaitlist | WS-REGISTRATION owns recovery; 0061 already reconciled per work spec; guardian and browser mutation acceptance remain |
| Withdrawal/transfer | Recover withdrawClassEnrollment, transferClassEnrollment and listEnrollmentPlacements | Persist placement history; guardian delegation; replay and concurrent capacity |
| Assessment item/form author/publish (assessment-state:51–60) | Recover authorAssessmentItem, publishAssessmentItem, authorAssessmentForm, publishAssessmentForm | Version pins and author authority; never expose scoring key to learner |
| Administration and assignment (51–65) | Recover createAssessmentAdministration, openAssessmentAdministration, appointAssessmentScorer, grantAssessmentAccess | Class/enrollment/grant scope and validity intervals |
| Attempt and response (66–80) | Recover startFixedAssessment, listFixedAssessmentItems, saveAssessmentResponse, submitFixedAssessment | Revision, idempotency, expiry, access revocation and persisted response |
| Scoring and result (81–97) | Recover listAssessmentScoringResponses, scoreAssessmentResponse, finalizeAssessmentResult | Assigned scorer only, exact response revision, stale score denial |
| Review and adoption (98–112) | Recover reviewAssessmentResult and adoptAssessmentResultIntoGradebook | Accepted review prerequisite, returned/rejected outcomes, immutable result and grade revision |
| Release (113–117) | Recover releaseGradeRevision and authorized gradebook readback | No learner disclosure prior to release; prior released result remains visible until replacement |
| External resource registration and resolution | Recover registerExternalResource and getExternalResource | Provider validation, immutable version, safe URL and grant-scoped access |
| External resource grants and event virtual meeting | Recover listExternalResourceGrants, issueExternalResourceGrant, revokeExternalResourceGrant, attachEventVirtualMeeting | Grantee, purpose, validity, event association, revoked access denied; do not create parallel storage |

## Owner coordination

AR-05 event operations are proposed extensions, not allocation or authorization to edit migrations. WS-REGISTRATION and existing assessment, scheduling, communications and external-resource owners retain their responsibilities. Reference local state is functional intent, not durable authority. Full route and test coverage remains outstanding (AR-00/20/21/22). Intake PR #113 is unmerged. PR #122 targets main for Stage 0 evidence; #119 remains the scope coordination record.
