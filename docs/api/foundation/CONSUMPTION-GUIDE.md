# Consumption guide

1. Generate or confirm `packages/sdk/src/generated/schema.ts`.
2. Create the client with the API origin and a token supplier.
3. Exchange an identity-provider ID token at `POST /api/v1/auth/sessions`.
4. Store the returned credential only in the supplier. Do not send the ID token again.
5. Call collection operations with `limit` and follow `nextCursor` through `iterateCollection`.
6. Send `idempotencyKey` on submissions, grades, and bookings. Reuse it only with the same payload.
7. Send the `expectedHead` from the submission read when recording a grade. A 409 `conflict_revision` means the head moved.
8. Switch context with `POST /api/v1/auth/context` and replace the stored credential through `credentialStore().replace`. The actor remains the authenticated person. Name another person as the subject of an authorized operation. A command while the open context represents someone else returns 403 `context_required`.
9. When `workspace.state` is `selection_required`, send `X-Becomuna-Organization` with an organization id from `organizations`. That selects a workspace. It does not change the actor.
10. `iterateCollection` returns `{ items, complete, nextCursor }`. `complete: false` means the page budget stopped before the collection ended; use `nextCursor` to continue. Do not treat that result as the full collection.
11. Treat 404 as absence. Do not use a 404 to confirm that a hidden record exists.
12. Read `correlationId` from an error body or `x-request-id` when reporting a failure. Do not log the bearer credential or ID token.
