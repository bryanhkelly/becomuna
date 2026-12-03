# Application consumption

Applications use `@becomuna/sdk` and no other client.

```ts
import {
  createBecomunaClient,
  becomunaError,
  iterateCollection,
} from '@becomuna/sdk';

const client = createBecomunaClient({
  baseUrl: 'https://api.example',
  accessToken: () => sessionCredential,
});
```

`createBecomunaClient(baseUrl)` still constructs a client for public calls such as liveness. Pass `accessToken` when the credential can change after `selectAuthContext`. The function is read on every request.

`becomunaError` returns a body only when `code` is one of the foundation error codes. `iterateCollection` returns `{ items, complete, nextCursor }`. A false `complete` means `maxPages` stopped early and `nextCursor` is the place to resume. `credentialStore().replace` keeps the bearer used by `createBecomunaClient` after `selectAuthContext`.

The first consumer is `apps/api/tests/integration/reference-workflows.test.ts`. It imports the SDK source, listens on the real host, and checks rows with a separate database session. Screen work is out of scope.
