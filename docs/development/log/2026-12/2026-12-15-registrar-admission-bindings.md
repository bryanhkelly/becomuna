# Registrar admission API consumer bindings

Revision: branch `cursor/registrar-admission-bindings-2dfb` after merge with `main` at #167 (`082dcee5`).

## Meaningful changes

- Registered `registerAdmissionReadRoutes` on the programs module so `listAdmissionApplications` and `listRegistrarAdmissionQueue` are exposed in OpenAPI and the generated SDK.
- Added `RegistrarAdmissionQueue` on the registrar page: operation-scoped queue readback and `decideApplication` commands via canonical SDK.
- Extended `AdmissionApplicationPanel` with deployment/person admission readback after submit and on reload.
- Reconciled with #167 (#152 PAP slice 1): shared `RegistrarAdmissionQueue` + `admission-queries` / `admission-state` from draft #147 boundaries work; removed inline `AdmissionQueuePanel` from enrollments.
- Recovered fail-closed admission history guards, server-paginated queue reads, and `admission-read-boundaries` / `admission-state` tests; applicant panel uses `useAdmissionHistory` with represented-person query identity.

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
