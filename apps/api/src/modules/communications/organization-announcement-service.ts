import type { Database } from '../../foundation/database.js';
import { withAttributedPrincipal as withActor } from '../../foundation/context.js';
import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './organization-announcement-repository.js';

/** What became of one email or push, in the order it is reported. */
export const deliveryOutcomes = [
  'delivered',
  'sent',
  'waiting',
  'summary',
  'read_first',
  'failed',
  'unknown',
  'no_address',
  'not_sent',
  'off',
] as const;
export type DeliveryOutcome = (typeof deliveryOutcomes)[number];

export type OrganizationAnnouncementInput = {
  place: repository.AnnouncementPlace;
  audience: repository.AnnouncementAudience;
  title: string;
  body: string;
  sendAt?: string;
  idempotencyKey: string;
};

const placesShown = 500;

const outcomeCounts = (counts: Record<string, number>) =>
  deliveryOutcomes.flatMap((outcome) =>
    counts[outcome] ? [{ outcome, people: counts[outcome] }] : [],
  );

/**
 * Announcements to an organization, a site or a program, and the delivery
 * report of every announcement. The database decides who may announce where,
 * resolves the audience and counts the report from the delivery records.
 */
export function createOrganizationAnnouncementService(database: Database) {
  return {
    places(credential: string, organizationId: string) {
      return withActor(
        database,
        credential,
        true,
        async (sql) => {
          const { rows } = await repository.announcementPlaces(
            sql,
            organizationId,
            placesShown + 1,
          );
          return {
            items: rows.slice(0, placesShown),
            complete: rows.length <= placesShown,
          };
        },
        organizationId,
      );
    },

    reach(
      credential: string,
      organizationId: string,
      place: repository.AnnouncementPlace,
      audience: repository.AnnouncementAudience,
    ) {
      return withActor(
        database,
        credential,
        true,
        async (sql) => {
          requireOwnPlace(place, organizationId);
          const row = (
            await repository.announcementReach(
              sql,
              organizationId,
              place,
              audience,
            )
          ).rows[0];
          return {
            learners: row?.learners ?? 0,
            family: row?.family ?? 0,
            staff: row?.staff ?? 0,
          };
        },
        organizationId,
      );
    },

    list(
      credential: string,
      organizationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withActor(
        database,
        credential,
        true,
        async (sql) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const { rows } = await repository.managedAnnouncements(
            sql,
            organizationId,
            fetchLimit,
            after,
          );
          return pageOf(
            rows.map((row) => ({
              announcementId: row.announcement_id,
              place: {
                kind: row.kind,
                id: row.place_id,
                name: row.place_name,
              },
              audience: row.audience,
              title: row.title,
              body: row.body,
              authorName: row.author_name,
              scheduledFor: instant(row.scheduled_for),
              publishedAt: instant(row.published_at),
              withdrawnAt: instant(row.withdrawn_at),
            })),
            limit,
            (row) => row.announcementId,
          );
        },
        organizationId,
      );
    },

    post(
      credential: string,
      organizationId: string,
      body: OrganizationAnnouncementInput,
    ) {
      return withActor(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireOwnPlace(body.place, organizationId);
          const announcementId = deterministicId([
            'organization-announcement',
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ]);
          const result = await repository.postAnnouncement(
            sql,
            [principal.sessionId, principal.digest],
            {
              organizationId,
              place: body.place,
              audience: body.audience,
              announcementId,
              title: body.title,
              body: body.body,
              sendAt: body.sendAt ?? null,
            },
          );
          requireReceipt(result.rows, announcementId);
          return { announcementId };
        },
        organizationId,
      );
    },

    withdraw(credential: string, announcementId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.withdrawAnnouncement(
          sql,
          [principal.sessionId, principal.digest],
          announcementId,
        );
        requireReceipt(result.rows, announcementId);
        return { announcementId, state: 'withdrawn' as const };
      });
    },

    report(credential: string, announcementId: string) {
      return withActor(database, credential, true, async (sql) => {
        const row = (await repository.announcementReport(sql, announcementId))
          .rows[0];
        if (!row)
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        return {
          told: row.told,
          learners: row.learners,
          family: row.family,
          staff: row.staff,
          opened: row.opened,
          muted: row.muted,
          email: outcomeCounts(row.email),
          push: outcomeCounts(row.push),
        };
      });
    },

    people(
      credential: string,
      announcementId: string,
      query: { limit?: number; cursor?: string },
    ) {
      return withActor(database, credential, true, async (sql) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const { rows } = await repository.announcementPeople(
          sql,
          announcementId,
          fetchLimit,
          after,
        );
        return pageOf(
          rows.map((row) => ({
            personId: row.person_id,
            name: row.name,
            part: row.part,
            email: row.email,
            push: row.push,
          })),
          limit,
          (row) => row.personId,
        );
      });
    },

    /** Received or written by the reader, in every organization. */
    mine(credential: string, query: { limit?: number; cursor?: string }) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const { rows } = await repository.myOrganizationAnnouncements(
          sql,
          [principal.sessionId, principal.digest],
          fetchLimit,
          after,
        );
        return pageOf(
          rows.map((row) => ({
            announcementId: row.announcement_id,
            organizationId: row.organization_id,
            organizationName: row.organization_name,
            placeName: row.place_name,
            authorPersonId: row.author_person_id,
            authorName: row.author_name,
            title: row.title,
            body: row.body,
            publishedAt: instant(row.published_at),
            isOwn: row.is_own,
            notificationId: row.notification_id,
            unread: row.unread,
          })),
          limit,
          (row) => row.announcementId,
        );
      });
    },
  };
}

/** The whole organization is only ever the one in the address. */
function requireOwnPlace(
  place: repository.AnnouncementPlace,
  organizationId: string,
) {
  if (place.kind === 'organization' && place.id !== organizationId)
    throw new ApiError(404, 'not_found', 'The resource was not found.');
}

function requireReceipt(rows: { id: string }[], expected: string) {
  requireMutationReceipt(rows[0]?.id, expected, {
    exact: true,
    failure: new ApiError(503, 'unavailable', 'Receipt unavailable.'),
  });
}
