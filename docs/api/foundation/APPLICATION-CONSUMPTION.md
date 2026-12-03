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

`becomunaError` narrows a non-2xx body to `{ code, message, correlationId, details? }`. `iterateCollection` follows `nextCursor` and stops at `maxPages`. It does not provide an unbounded fetch-all.

The first consumer is `apps/api/tests/integration/reference-workflows.test.ts`. It imports the SDK source, listens on the real host, and checks rows with a separate database session. Screen work is out of scope.
