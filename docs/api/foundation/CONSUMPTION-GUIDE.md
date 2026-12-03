# Consumption guide

1. Generate or confirm `packages/sdk/src/generated/schema.ts`.
2. Create the client with the API origin and a token supplier.
3. Exchange an identity-provider ID token at `POST /api/v1/auth/sessions`.
4. Store the returned credential only in the supplier. Do not send the ID token again.
5. Call collection operations with `limit` and follow `nextCursor` through `iterateCollection`.
6. Send `idempotencyKey` on submissions, grades, and bookings. Reuse it only with the same payload.
7. Send the `expectedHead` from the submission read when recording a grade. A 409 `conflict_revision` means the head moved.
8. Switch context with `POST /api/v1/auth/context` and replace the stored credential. Writes while representing someone else return 403 `context_required`.
9. Treat 404 as absence. Do not use a 404 to confirm that a hidden record exists.
10. Read `correlationId` from an error body or `x-request-id` when reporting a failure. Do not log the bearer credential or ID token.
