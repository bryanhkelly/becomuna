import type { Database } from '../../foundation/database.js';
import {
  requireOperationWorkspace as requireOperation,
  withAttributedPrincipal,
  withSessionSql,
  withWorkspacePrincipal,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import { requireMutationReceipt as requireReceipt } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { instant, pageOf, pageInput } from '../../foundation/http.js';
import * as repository from './repository.js';

export function bookingCommandId(
  actorPersonId: string,
  idempotencyKey: string,
): string {
  return deterministicId(['conference-booking', actorPersonId, idempotencyKey]);
}

export function createConferenceService(database: Database) {
  return {
    dependents(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.dependents(sql, fetchLimit, after);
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
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.slots(sql, learnerId, fetchLimit, after);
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
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.bookings(sql, fetchLimit, after);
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const bookingId = bookingCommandId(
            principal.actorPersonId,
            body.idempotencyKey,
          );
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const nextId = bookingCommandId(
            principal.actorPersonId,
            body.idempotencyKey,
          );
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
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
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
    createSeries(
      credential: string,
      body: { operationId: string; title: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOperation(principal, body.operationId);
          const seriesId = deterministicId([
            'conference-series',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const receipt = await repository.createSeries(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            seriesId,
            operationId: body.operationId,
            title: body.title,
          });
          requireReceipt(receipt.rows[0]?.id, seriesId);
          return { seriesId, state: 'draft' as const };
        },
      );
    },
    publishSeries(credential: string, seriesId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const receipt = await repository.publishSeries(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            seriesId,
          });
          requireReceipt(receipt.rows[0]?.id, seriesId);
          return { seriesId, state: 'published' as const };
        },
      );
    },
    createSlot(
      credential: string,
      seriesId: string,
      body: {
        calendarId: string;
        title: string;
        startsAt: string;
        endsAt: string;
        capacity: number;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const slotId = deterministicId([
            'conference-slot',
            seriesId,
            body.idempotencyKey,
          ]);
          const eventId = deterministicId([
            'conference-slot-event',
            seriesId,
            body.idempotencyKey,
          ]);
          const receipt = await repository.createSlot(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            seriesId,
            slotId,
            eventId,
            calendarId: body.calendarId,
            title: body.title,
            startsAt: body.startsAt,
            endsAt: body.endsAt,
            capacity: body.capacity,
          });
          requireReceipt(receipt.rows[0]?.id, slotId);
          return {
            slotId,
            eventId,
            seriesId,
            startsAt: body.startsAt,
            endsAt: body.endsAt,
            capacity: body.capacity,
          };
        },
      );
    },
    createSlotRun(
      credential: string,
      seriesId: string,
      body: {
        calendarId: string;
        title: string;
        firstStartsAt: string;
        slotMinutes: number;
        slotsPerDay: number;
        weeks: number;
        capacity: number;
        idempotencyKey: string;
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const runId = deterministicId([
            'conference-slot-run',
            seriesId,
            body.idempotencyKey,
          ]);
          const rows = await repository.createSlotRun(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            seriesId,
            runId,
            calendarId: body.calendarId,
            title: body.title,
            firstStartsAt: body.firstStartsAt,
            slotMinutes: body.slotMinutes,
            slotsPerDay: body.slotsPerDay,
            weeks: body.weeks,
            capacity: body.capacity,
          });
          return {
            runId,
            seriesId,
            slots: rows.rows.map((row) => ({
              slotId: row.slot_id,
              eventId: row.event_id,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
            })),
          };
        },
      );
    },
    series(
      credential: string,
      operationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withWorkspacePrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireOperation(principal, operationId);
          const rows = await repository.series(
            sql,
            operationId,
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              operationId: row.operation_id,
              organizerId: row.organizer_id,
              title: row.title,
              state: row.state,
              slotCount: Number(row.slot_count),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    prepare(
      credential: string,
      bookingId: string,
      body: {
        idempotencyKey: string;
        body: string;
        visibility: 'staff_private' | 'authorized_participants';
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const noteId = deterministicId([
            'conference-preparation',
            principal.actorPersonId,
            bookingId,
            body.idempotencyKey,
          ]);
          const receipt = await repository.prepare(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            bookingId,
            noteId,
            body: body.body,
            visibility: body.visibility,
          });
          requireReceipt(receipt.rows[0]?.id, noteId);
          return {
            bookingId,
            noteId,
            visibility: body.visibility,
            state: 'prepared' as const,
          };
        },
      );
    },
    complete(
      credential: string,
      bookingId: string,
      body: {
        idempotencyKey: string;
        outcome: 'held' | 'no_show';
        note: string;
        visibility: 'staff_private' | 'authorized_participants';
        followUp?: { title: string };
      },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const noteId = deterministicId([
            'conference-outcome',
            principal.actorPersonId,
            bookingId,
            body.idempotencyKey,
          ]);
          const receipt = await repository.complete(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            bookingId,
            noteId,
            body: body.note,
            visibility: body.visibility,
            outcome: body.outcome,
            followUpActionId: body.followUp
              ? deterministicId([
                  'conference-follow-up-action',
                  principal.actorPersonId,
                  bookingId,
                  body.idempotencyKey,
                ])
              : null,
            followUpTitle: body.followUp?.title ?? null,
          });
          requireReceipt(receipt.rows[0]?.id, bookingId);
          return {
            bookingId,
            noteId,
            outcome: body.outcome,
            state:
              body.outcome === 'held'
                ? ('completed' as const)
                : ('no_show' as const),
            visibility: body.visibility,
          };
        },
      );
    },
    notes(
      credential: string,
      bookingId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.notes(sql, bookingId, fetchLimit, after);
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            bookingId: row.booking_id,
            authorId: row.author_id,
            body: row.body,
            visibility: row.visibility,
            createdAt: instant(row.created_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
  };
}
