import type { Database } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  withPrincipal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';

export function requireReceipt(
  actual: string | undefined,
  expected: string,
): void {
  if (actual !== expected.toLowerCase()) {
    throw new ApiError(500, 'internal_error', 'An unexpected error occurred.');
  }
}

export function createConferenceService(database: Database) {
  return {
    dependents(credential: string, query: { limit?: number; cursor?: string }) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.dependents(sql, limit + 1, after);
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            personId: row.person_id,
            givenName: row.given_name,
            familyName: row.family_name,
            validFrom: instant(row.valid_from),
            validTo: instant(row.valid_to),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    slots(
      credential: string,
      learnerId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.slots(sql, learnerId, limit + 1, after);
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            seriesId: row.series_id,
            title: row.title,
            startsAt: instant(row.starts_at),
            endsAt: instant(row.ends_at),
            capacity: row.capacity,
            booked: row.booked,
            remaining: row.remaining,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    bookings(credential: string, query: { limit?: number; cursor?: string }) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.bookings(sql, limit + 1, after);
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            seriesId: row.series_id,
            title: row.title,
            state: row.state,
            learnerId: row.learner_id,
            startsAt: instant(row.starts_at),
            endsAt: instant(row.ends_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    book(
      credential: string,
      body: { slotId: string; learnerId: string; idempotencyKey: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          // The idempotency identity must not depend on the request payload.
          // A repeated key with a changed slot or learner must collide at the
          // authoritative command rather than silently create another booking.
          const bookingId = deterministicId([
            'booking',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const receipt = await repository.book(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            slotId: body.slotId,
            learnerId: body.learnerId,
            bookingId,
            replaceId: null,
          });
          requireReceipt(receipt.rows[0]?.id, bookingId);
          return {
            bookingId,
            slotId: body.slotId,
            learnerId: body.learnerId,
            state: 'booked',
          };
        },
      );
    },
    replace(
      credential: string,
      bookingId: string,
      body: { slotId: string; learnerId: string; idempotencyKey: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const nextId = deterministicId([
            'booking-replacement',
            principal.actorPersonId,
            bookingId,
            body.slotId,
            body.idempotencyKey,
          ]);
          const receipt = await repository.book(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            slotId: body.slotId,
            learnerId: body.learnerId,
            bookingId: nextId,
            replaceId: bookingId,
          });
          requireReceipt(receipt.rows[0]?.id, nextId);
          return {
            bookingId: nextId,
            replacedBookingId: bookingId,
            slotId: body.slotId,
            learnerId: body.learnerId,
            state: 'booked',
          };
        },
      );
    },
    cancel(credential: string, bookingId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const receipt = await repository.cancel(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            bookingId,
          });
          requireReceipt(receipt.rows[0]?.id, bookingId);
          return { bookingId, state: 'cancelled' };
        },
      );
    },
  };
}
