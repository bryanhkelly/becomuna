# APP-06 implementation evidence

Status: implementation integrated into the APP-00 native-session web foundation; authenticated acceptance requires an approved API/database and activated synthetic personas, plus closure of the known attendance consumer defect.

Starting revision: `b1add1403be972caace17e63d1f6ab1d7ca6df9f`

## Implemented slices

- `/family`: canonical dependent, guardian-authority, enrollment-placement, notification, released learner gradebook, revocation, and context-scoped empty/error states.
- `/conferences`: series, slot lookup, bookings, create, publish, book, replace, cancel, prepare, complete, and permitted note reads.
- `/registrar`: enrollment placement, academic-student and transcript reads; academic year, term, student, placement, official grade, credit, transcript, eligibility, and graduation commands.
- `/attendance`: official daily-attendance read with explicit supersession lineage plus canonical write/correction command.
- `/student-services`: subject-scoped restricted read and distinct support-plan, health-visit, custody-hold, safeguarding-case, and pickup commands.
- Shared command retry behavior now carries one stable in-memory idempotency key across an ambiguous failed attempt and rotates it after input changes or success.
- Routes use the shared ProductShell, session/account context, generated SDK, `useSdkQuery`, Brentwood records/forms, and the existing safe-draft `OperationForm` boundary.

All command authorization is evaluated by the canonical API. Navigation and input visibility are not treated as authorization. No browser/database access, alternate API, Section, duplicate enrollment model, or locally generated issued record was introduced.

## Explicitly unsupported or incomplete

- APP-01/JOINT-03: guardian establishment remains unavailable in the UI because the accepted invitation, source evidence, effective interval, and purpose-scope correction from issue #64 is not represented by an accepted self-service workflow. The screen does not accept self-asserted guardian identity.
- APP-02: the generated SDK has no accepted family read for application, offer, acceptance/decline, family readiness, documents, signature, or explicit waitlist/seat follow-through. The family page hands discovery and registration to the existing APP-02 routes and does not infer those states from enrollment.
- API-02/JOINT-03: registrar and learner daily-attendance retrieval remain open in `docs/api/phases/API-02-JOINT-03-HANDOFF.md`. The screen displays the canonical 403/404 and does not substitute another read model.
- API-02: there are no accepted readers for academic year, term, academic placement, official grade, credit award, or graduation decision histories. Commands are wired, but no local aggregate or inferred lineage is displayed.
- JOINT-03: report cards, locally generated credentials, official artifact download, credential verification/reissue, accommodation workflows, referrals, statutory compliance determinations, and missing parent-specific projections remain release gaps. A transcript snapshot shown in the UI is explicitly not represented as a credential or locally issued PDF.
- JOINT-03/DB-01: restricted-record negative cases, revocation, purpose, sibling isolation, expiry, and foreign-operation behavior require accepted persisted acceptance evidence. This implementation calls only purpose-specific endpoints and retains fail-closed error states.
- API-02: notification read state is implemented, but no live delivery, eligibility, consent, watch subscription, field-trip permission, or family alert behavior is claimed.

## Transfer map

| Owner             | Required closure                                                                                                                                                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API-02            | Application/offer/family read projections; accepted document/signature lifecycle; registrar attendance read authorization; learner operation-workspace 404; missing academic issuance readers; missing report-card/credential/artifact contracts; accepted family communication and permission projections.       |
| JOINT-03          | Guardian scope/consent correction and accepted establishment workflow; restricted support/accommodation/referral lifecycle; purpose/expiry/revocation authorization matrices for health, custody, safeguarding, pickup, and attendance; conference and notification negative cases; learner workspace resolution. |
| DB-01             | Any invariant correction required for attendance lineage, purpose-bound authority, academic issuance lineage, or restricted-record isolation, without raw-table access from the app.                                                                                                                              |
| Integration owner | Supply the approved disposable or persistent API/database, activate centrally managed native synthetic personas, and retain the accepted Brentwood/SDK revision before licensed workflow acceptance.                                                                                                              |

## Verification

Passed:

- `npx eslint apps/web/src/app.tsx apps/web/src/components/operation-form.tsx apps/web/src/pages/family-page.tsx apps/web/src/pages/registrar-page.tsx apps/web/src/pages/attendance-page.tsx apps/web/src/pages/conferences-page.tsx apps/web/src/pages/student-services-page.tsx`
- `npm test -w @becomuna/web`: 3 tests passed.
- `npm run build -w @becomuna/web`: production build passed; Vite reported the existing large-chunk warning.
- Focused editor diagnostics: no errors in the APP-06 files or shared route/form integration.
- Browser native authentication rendering reviewed at 390 x 844 and 1440 x 900. Email/access-code and invitation modes remained readable without overlap; no external provider configuration was required.

Final full typecheck note: the APP-06 slice compiled and typechecked during integration. The final global rerun was blocked by two concurrent, unrelated APP-02 references in `apps/web/src/pages/class-detail.tsx` to ungenerated POST paths `/api/v1/classes/{classId}/staff` and `/api/v1/classes/{classId}/schedule`. Those are not APP-06 changes and were not rewritten.

## Acceptance still required

Authenticated browser acceptance requires the approved API/database and centrally activated native synthetic personas; no OIDC, client ID, callback URL, or external identity-provider credential is required. The following remain required before APP-06 can be accepted:

1. Registrar, guardian, learner, unrelated actor, sibling, revoked role, expired authority, and foreign-tenant sessions obtained through the shared native development-session helper and canonical API runtime.
2. Independent persisted readback for every applied command, replay/idempotency, correction/supersession lineage, and denied cross-subject/operation cases.
3. The seven end-to-end scenarios from APP-06, including conference stale-slot behavior, grade-to-transcript, restricted safety workflows, and ordinary-error draft retention.
4. Responsive, keyboard, focus, screen-reader, zoom, deep-link, context-switch, refresh, and history checks on authenticated feature routes at 320, 390, 768, 1280, and 1440 CSS px.
5. Separate acceptance gates for licensed school-of-record operations and community/noncredit use. This implementation does not declare licensed readiness.
