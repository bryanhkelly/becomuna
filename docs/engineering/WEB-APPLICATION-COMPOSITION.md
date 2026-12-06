# Web application composition

## Ownership

Route pages resolve the authenticated workspace, route parameters, navigation and feature composition. Extract cohesive feature panels, forms, read projections and controls into components. A component may own a canonical SDK interaction; pure presentation components receive explicit state and callbacks. Avoid page-to-page component imports and duplicate visual primitives. All authenticated UI uses the approved Brentwood public exports and layout-only application styles.

## Reads

Use `useSdkQuery` from `apps/web/src/lib/query.ts`. Query keys include the effective actor/represented subject and workspace scope, plus resource identity and relevant filters. Pass the supplied AbortSignal to SDK reads and collection iteration. Distinguish unavailable, failed, loading, empty, incomplete and successful projections. A request completion from a prior scope must not be published into the current workspace.

## Writes

Use `useSdkMutation` or the shared `OperationForm` for a single logical command. The shared lifecycle owns the in-flight lock, command error, accepted receipt, retry key and readback callback. Keep the same key on an ambiguous retry of an unchanged command; reset it when the user changes the draft or pass an explicit intent representing the exact payload. New resource IDs and multi-command lifecycle receipts are not interchangeable with idempotency keys. For a multi-command workflow preserve each stable identifier, accepted receipt and dependent operation; do not mechanically replace its retry logic. Do not report a successful write as rejected merely because readback failed. Scope changes hide old results and prevent stale callbacks, not necessarily server execution already in flight. Use Brentwood `MutationNotice` for command and readback errors.

## Dates

Use `formatDate`, `formatDateTime`, `formatMonth` and `viewerTimeZone` from `lib/format.ts` for date display. Date-only values are civil dates and do not shift with viewer timezone. Supply an authoritative site/event timezone when returned by the API; otherwise instant display follows viewer locale and zone. Invalid site zones use explicit ISO display, not an invented zone. Business scheduling calculations, input conversion, and stored dates remain in their canonical domain logic.

## Verification

Component tests run with React Testing Library and jsdom under the existing web test command. Use controlled fake command callbacks only in isolated component tests; actual authorization and persisted effects remain covered by canonical API and browser workflows. Exercise permission-dependent controls, busy/disabled behavior, errors, empty states, retries, scope changes and readback. Run the full canonical lint, format, typecheck, build, Brentwood, unit, database/API and browser gates before integration into main.

The consolidation refactor prioritizes learner Class, staff Class and facilitator workflows. Remaining large pages and specialized multi-step mutations require incremental extraction and complete regression evidence, not mechanical rewrites.
