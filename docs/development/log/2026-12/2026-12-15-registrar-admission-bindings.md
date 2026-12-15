# Registrar admission API consumer bindings

Revision: branch `cursor/registrar-admission-bindings-2dfb`.

## Meaningful changes

- Registered `registerAdmissionReadRoutes` on the programs module so `listAdmissionApplications` and `listRegistrarAdmissionQueue` are exposed in OpenAPI and the generated SDK.
- Added `RegistrarAdmissionQueue` on the registrar page: operation-scoped queue readback and `decideApplication` commands via canonical SDK.
- Extended `AdmissionApplicationPanel` with deployment/person admission readback after submit and on reload.
- Registrar queue UX aligned with typical admissions review: deployment picker from `listDeployments`, pending vs all filter, application detail facts, and explicit offer/decision context for applicants after admit.

## Verification

Delegated to verification agent: regenerate contracts/SDK already committed; exercise registrar queue and applicant readback under operation workspace with disposable DB.

## Remaining work

- Coordinator may record AR consumer evidence in capability/scenario registers after acceptance.
- Pagination beyond bounded queue pages; optional server-side `operationId` on `listDeployments` if deployment catalogs outgrow client filtering.
- Applicant offer acceptance remains coupled to enrollment/reservation commands (`admissionOfferId`), not a separate HTTP surface in this slice.

## References

- `apps/api/src/modules/programs/admission-routes.ts`
- `apps/web/src/components/registrar-admission-queue.tsx`
- `apps/web/src/components/admission-application-panel.tsx`
