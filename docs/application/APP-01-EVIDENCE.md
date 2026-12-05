# APP-01 institutional administration evidence

Status: implementation complete for supported generated contracts; authenticated browser and persisted-readback acceptance remains blocked by missing runtime credentials.

This working-tree implementation follows the accepted WS-01 consumer contract, capability matrix, CAN OS disposition, and scenario register. It uses APP-00's shared session, route, scope-header, query-cache, SDK, and Brentwood composition. It does not modify generated OpenAPI/SDK artifacts, API routes, database schema, or Brentwood source.

## Implemented routes and operations

| APP-01 package | Route                                              | Canonical operations                                                                                                                                                                                                       |
| -------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01-01/02      | `/organizations`, `/organizations/:organizationId` | `listOrganizations`, `getOrganization`, `createOrganization`                                                                                                                                                               |
| A01-03/04      | `/organizations/:organizationId`                   | `listOperations`, `createOperation`, `listSites`, `createSite`, `createSpace`                                                                                                                                              |
| A01-05/06      | `/organizations/:organizationId/people`            | `listOrganizationPeople`, `upsertPersonOperationProfile`, `listPersonOperationProfiles`, `createStaffInvitation`, `bindStaffIdentity`, `acceptRoleAssignment`, `assignRole`, `listRoleAssignments`, `revokeRoleAssignment` |
| A01-07         | `/organizations/:organizationId/people`            | `placeOperationStaff`, `endOperationStaffPlacement`, `getOrganizationAccount`, `disableOrganizationAccount`, `enableOrganizationAccount`, `setGlobalAccountStatus`                                                         |
| A01-08         | `/organizations/:organizationId/relationships`     | `createNetwork`, `proposeAffiliation`, `acceptAffiliation`, `listAffiliations`, `revokeAffiliation`                                                                                                                        |
| A01-09         | `/organizations/:organizationId/classification`    | `createTag`, `assignTag`, `removeTagAssignment`, `listOrganizationRecords`                                                                                                                                                 |
| A01-10         | `/organizations/:organizationId/settings`          | `listChannelChoices`, `setChannelChoice`                                                                                                                                                                                   |

All protected calls use the generated `@becomuna/sdk`, the API-issued session credential, and APP-00's current organization/operation/site headers. Every mutation preserves the retained form values after failure and reports success only from the canonical API response.

## UX and authority boundaries

- Organization creation does not claim ownership, accreditation, operating approval, website publication, or enrollment authority.
- Operations are not assumed to be schools. Site rows show returned name, kind, timezone, status, and entity identity without inventing owner/operator relationships absent from `listSites`.
- People are shown as distinct Person records and scoped assignments. Name and role filtering is server-bounded and paged.
- Person/account/role/operation placement/Class staffing remain distinct. Operation placement copy does not imply gradebook authority.
- Invitation, identity binding, acceptance, revocation, global account changes, affiliation acceptance, and tag removal remain subject to canonical API authorization and state transitions.
- Organization disable and global account disable are separate commands with explicit warnings. Enable does not claim that revoked roles are restored.
- Affiliation proposal and acceptance are separate target-actor actions. No network, affiliation, or tag is treated as an access grant.
- Tags use canonical entity references and exact tag IDs. No standalone tag directory or assignment history is fabricated because those reads are not in the generated contract.
- Unsupported editing/archive, network listing, broad profile fields, governance/compliance screens, reporting, and Launch Studio behavior are explicit handoffs rather than fake actions.

## Verification

Executed against the integrated working tree:

```text
npx eslint <APP-01 source files> --max-warnings 0
npx prettier --check <APP-01 source files and stylesheet>
npm run typecheck -w @becomuna/web
npm test -w @becomuna/web
npm run build -w @becomuna/web
```

Results:

- ESLint passed with zero warnings/errors for APP-01 TypeScript files.
- Prettier passed for all APP-01 files and the updated stylesheet.
- Web TypeScript completed without diagnostics.
- Five web tests passed, including APP-01 route registration and canonical operation-path coverage.
- Vite built 2,140 modules. The existing advisory for an entry chunk larger than 500 kB remains; the build succeeds.
- Browser shell loaded at `http://localhost:5173/` and rendered the APP-00 native sign-in and invitation states. At 320, 390, 768, 1280, and 1440 CSS pixels: one `<main>`, one `<h1>`, expected sign-in heading, and `scrollWidth === viewport width` with no horizontal overflow.

## Acceptance execution prerequisite

The following required runtime inputs are not configured in this session:

- `BECOMUNA_ADMIN_URL`
- `BECOMUNA_DISPOSABLE=1`
- `DATABASE_URL`
- the native synthetic persona bootstrap and activation run from APP-00
- the shared `openSyntheticNativeSession()` helper or an authenticated browser session established through APP-00

Consequently, this implementation does not claim authenticated multi-actor browser acceptance, context A/B isolation, invitation delivery, persisted mutation readback, role-revocation denial, affiliation target acceptance, tag replay/removal, or independent SQL verification. No fake session, direct database path, test-only bypass, production credential, or primary mutation was introduced.

The retained WS-01 scenario register remains the required scenario contract. Close this gate on an approved disposable target by activating ordinary synthetic actors through canonical identity operations, then recording actor/context, route, operation/correlation/resource IDs, response, independent persisted readback, and negative foreign/expired/revoked/replay/concurrent cases for the six required scenarios.

## Owner handoffs

- APP-00/environment owner: provide the approved API/database plus activated native synthetic actors for authenticated browser, context switching, invitation, revocation, and persistence verification. APP-01 does not require OIDC runtime values.
- API-02/JOINT-03: add read contracts only if product acceptance requires network directories, tag directories, tag-assignment history, operation/site detail reads, or editable organization records; APP-01 does not invent them.
- URL owner: activate friendly organization/network/site identities only after the accepted canonical contract is available.
- Identity provider owner: approve live invitation fulfillment and identity binding acceptance. The UI uses the canonical command but does not claim external delivery.
- APP-02/APP-04/APP-03 consumers: consume stable operation, site, Person, and role record IDs from these workflows. APP-01 does not create deployment, Class staffing, learner, or gradebook authority surfaces.

## Integration status

The implementation is present in the working tree and is not claimed accepted or committed on `main`. It is ready for serial review once unrelated concurrent backend/model changes complete their own owner gates. Authenticated acceptance remains the APP-01 exit blocker.
