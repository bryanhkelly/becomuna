# Admission review and offer screens

## Meaningful changes

This slice adds web consumers for twelve admission operations that had none. It makes no API or database change. The work extends the existing admission surfaces; it does not add a separate admissions product.

- **Registrar review in enrollment operations.** The admissions queue on `/enrollments` gains a **Review application** row action. The action opens a Brentwood `Drawer`, matching the review drawer in the Brentwood enrollment operations page. The drawer has:
  - the applicant, the opportunity and status, with links to the applicant's person record and the deployment record;
  - **Start review** (`POST /applications/{id}/reviews`);
  - the decision. The decision moves from the separate panel into the drawer and follows the Brentwood "Review decision" then "Record application decision" confirmation.
  - review requests and notes (`GET …/review-items`), with:
    - **Request information**, which returns the application to the applicant as a draft;
    - **Cancel request**;
    - **Record note**, shared with the applicant or kept for registrars only;
  - the admission offer, with its conditions (`GET`/`POST …/conditions`) and the staff transitions: met, waived, expired or cancelled. It also has **Extend offer** (`…/expiry-extensions`).
- **Deep links.** The drawer opens from `?application=<id>`, or from `?deploymentId=&personId=`, which the home dashboard's existing **Review application** action already sends. The person record's Admissions list now offers **Review application**. The read-only queue on `/registrar` links each row to the review.
- **Applicant and guardian workspace.** `/discover/:deploymentId/application` (**Application and offer**) sits under the learning opportunity, with breadcrumbs back to it. A guardian picks among dependents with enrollment authority, with the same rules as the discovery admission panel. The workspace offers:
  - **Save draft** (`POST /application-drafts`) and **Submit application**;
  - submitting a draft;
  - **Withdraw application**;
  - the school's requests and shared notes;
  - the offer's conditions, which the family may report as met;
  - **Accept offer** or **Decline offer** (`…/responses`). Acceptance waits until every condition is met or waived.

  After acceptance, the workspace points to the opportunity's Classes for registration. The home dashboard's **View application** action for applicants and guardians now opens this workspace.

- **One application key.** The server derives an application from the idempotency key, so a draft must be submitted with its own key. Draft, submit and the discovery submission now share `applicationKey(deploymentId, personId, history)`. That key counts the person's earlier closed applications.
- **Shared rules and wording.** `lib/admission-workflow.ts` holds the state rules, mirrored from the SQL functions, and one status vocabulary. It also holds the applicant's next-step wording, adapted from CAN OS guardian offers. `components/command-confirmation.tsx` gives every state change an explicit `ActionDialog` confirmation with server readback.

## Verification

The following checks pass in the worktree:

- web `tsc`;
- `eslint apps/web --max-warnings 0`;
- `prettier --check apps/web docs`;
- `architecture:check`, with no new debt;
- `brentwood:check`;
- `docs:check`;
- unit tests: `admission-workflow` (8), `admission-state`, `navigation-cohesion` and `activity-route-policy`.

There was no browser or integration run.

## Remaining work

- **Admission notifications.** No admission notification kind exists, so changes to an application or offer do not reach the applicant's or registrar's notifications. Adding them needs an API change.
- **Applicant list across opportunities.** No applicant-scoped read lists a person's applications across opportunities. My Learning and Family therefore cannot list them, and the workspace is reached from the home dashboard projection.
- **Placement of the applicant workspace (blocks `brentwood:pages`).** `/discover/:deploymentId/application` is still a route page of its own, assembled from Brentwood primitives, so `npm run brentwood:pages` refuses `admission-application-page.tsx`. No vendored page export can host it: the `DiscoveryDetailPage` `admission` prop is a closed data contract (applicant choice, application history rows, one initial submit) with no content or link slot, `WorkspaceHomePage` and `FamilyPage` have no slot for one opportunity's application, and `MyLearningPage` sections are about the learner's placements, not one opportunity's admission. The workspace belongs in the opportunity page. Brentwood needs one of: an `admission.workspace?: ReactNode` (or `admissionDetail?: ReactNode`) slot on `DiscoveryDetailPage` rendered in its admission section for `kind: "application"`, so the opportunity page shows drafts, requests, withdrawal and the offer in place (opened with `/discover/:deploymentId?personId=`); or, at minimum, an `href`/`actions` per `DiscoveryDetailApplication` row. Until then the opportunity page cannot link to the workspace, and the workspace is reached from the home dashboard's **View application** action.
- **Older applications.** Applications submitted with a random key before this change cannot be resubmitted from the web after an information request. The fix needs an API change: a submit-by-application command, or exposing the key.
- **Cancelled requests.** Cancelling the last open information request leaves the application in draft. The server does not restore it to under review.
- **Linked learning requirements.** Offer conditions can link a learning requirement, but no requirement picker is offered yet.
- **Queue paging.** The registrar drawer only opens for an application on the current queue page.

## References

- [WS-PROGRAMS-ADMISSIONS-PATHWAYS](../../work/PROGRAMS-ADMISSIONS-PATHWAYS.md)
- Brentwood reference:
  - `apps/reference/enrollment-operations.ts`
  - `apps/reference/guided-decision.tsx`
  - `apps/reference/intake-records.ts`
  - `apps/reference/enrollment-policy.tsx`
  - `src/reference/enrollment-operations-page.stories.tsx`, for the review drawer and decision confirmation
- CAN OS (`e8a513c`):
  - `src/modules/enrollment/admissions-offer-service.ts`
  - `src/routes/guardian.admission-offers.tsx`, for offer wording and the decline confirmation
  - `src/components/admissions/AdmissionsDecisionActions.tsx`
  - `src/platform/notifications/policies/admissions-stage-changed.ts`
