# Registrar admission API consumer bindings

Revision: branch `cursor/registrar-admission-bindings-2dfb`.

## Meaningful changes

- Registered `registerAdmissionReadRoutes` on the programs module so `listAdmissionApplications` and `listRegistrarAdmissionQueue` are exposed in OpenAPI and the generated SDK.
- Added `RegistrarAdmissionQueue` on the registrar page: operation-scoped queue readback and `decideApplication` commands via canonical SDK.
- Extended `AdmissionApplicationPanel` with deployment/person admission readback after submit and on reload.

## Verification

Delegated to verification agent: regenerate contracts/SDK already committed; exercise registrar queue and applicant readback under operation workspace with disposable DB.

## Remaining work

- Coordinator may record AR consumer evidence in capability/scenario registers after acceptance.
- Pagination beyond bounded queue pages and deployment filter UX refinements if needed.

## References

- `apps/api/src/modules/programs/admission-routes.ts`
- `apps/web/src/components/registrar-admission-queue.tsx`
- `apps/web/src/components/admission-application-panel.tsx`