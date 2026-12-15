# Module template

Copy this shape for a new bounded module. Do not copy another module's repository.

```text
apps/api/src/modules/<name>/repository.ts
apps/api/src/modules/<name>/service.ts
apps/api/src/modules/<name>/routes.ts
```

`repository.ts` exports functions that accept the transaction `Sql` and call one database function each. Parameters are bound. Identifiers are not concatenated.

`service.ts` exports `create<Name>Service(database)`. It runs protected work through the foundation session wrappers (`withSessionSql`, `withSessionPrincipal`, `withCommandAttributionBoundary`, `withAttributedPrincipal`, or `withWorkspacePrincipal`), checks the resource is visible, and returns the documented DTO. It does not import another module or the internal `withPrincipal` helper.

`routes.ts` exports `register<Name>Routes(app, database)`. Each route declares `operationId`, a tag, bearer security when required, and response schemas for the success and error statuses it produces. The handler reads the bearer credential and calls the service.

Register the function from `createApp` after the identity routes. Add the tag to the OpenAPI document in that same file. Run `npm run contracts:generate` and `npm run sdk:generate`, then review the diff.

A deferred component does not get a directory until a reference workflow needs it.
