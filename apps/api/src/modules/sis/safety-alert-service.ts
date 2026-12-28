import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';

export type Page = { limit?: number; cursor?: string };
export type SendAlert = {
  operationId: string;
  aboutId?: string;
  body: string;
  idempotencyKey: string;
};
export type ReplyAlert = { body: string; idempotencyKey: string };
export type AlertSetting = {
  enabled: boolean;
  reviewerName?: string;
  reviewerRole?: string;
  reviewedOn?: string;
  idempotencyKey: string;
};

type AlertRow = {
  report_id: string;
  learner_name: string;
  sent_at: Date;
  last_message_at: Date;
  case_state: string | null;
};

function commandId(principal: Principal, kind: string, ...keys: string[]) {
  return deterministicId([kind, principal.actorPersonId, ...keys]);
}

async function command(
  sql: Sql,
  statement: string,
  values: unknown[],
  expected: string,
) {
  const result = await sql.query<{ id: string }>(
    `SELECT becomuna_auth.${statement} AS id`,
    values,
  );
  requireMutationReceipt(result.rows[0]?.id, expected);
}

/** Safety alerts between a learner and the safeguarding team. The database
 * decides who may send, open and answer one; nobody else learns it exists. */
export function createSafetyAlertService(database: Database) {
  function list(credential: string, query: Page, operationId: string | null) {
    return withActor(database, credential, true, async (sql, principal) => {
      const { limit, fetchLimit, after } = pageInput(query);
      const result = await sql.query<AlertRow>(
        'SELECT * FROM becomuna_auth.list_safety_alerts($1,$2,$3,$4,$5)',
        [principal.sessionId, principal.digest, operationId, fetchLimit, after],
      );
      return pageOf(
        result.rows.map((row) => ({
          reportId: row.report_id,
          learnerName: row.learner_name,
          sentAt: instant(row.sent_at),
          lastMessageAt: instant(row.last_message_at),
          caseState: row.case_state,
        })),
        limit,
        (row) => row.reportId,
      );
    });
  }
  return {
    mine: (credential: string, query: Page) => list(credential, query, null),
    team: (credential: string, query: Page & { operationId: string }) =>
      list(credential, query, query.operationId),
    places(credential: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        // One round trip for every place and the people who can be told there.
        const result = await sql.query<{
          operation_id: string;
          organization_name: string;
          person_id: string | null;
          display_name: string | null;
          reads_alerts: boolean | null;
        }>(
          `SELECT place.operation_id, place.organization_name,
             person.person_id, person.display_name, person.reads_alerts
           FROM becomuna_auth.safety_alert_places($1,$2) WITH ORDINALITY
             AS place(operation_id, organization_name, position)
           LEFT JOIN LATERAL becomuna_auth.safety_alert_people(
             $1,$2,place.operation_id) WITH ORDINALITY
             AS person(person_id, display_name, reads_alerts, position) ON true
           ORDER BY place.position, person.position`,
          [principal.sessionId, principal.digest],
        );
        const items: {
          operationId: string;
          organizationName: string;
          people: {
            personId: string;
            displayName: string | null;
            readsAlerts: boolean | null;
          }[];
        }[] = [];
        for (const row of result.rows) {
          let place = items.at(-1);
          if (place?.operationId !== row.operation_id) {
            place = {
              operationId: row.operation_id,
              organizationName: row.organization_name,
              people: [],
            };
            items.push(place);
          }
          if (row.person_id !== null) {
            place.people.push({
              personId: row.person_id,
              displayName: row.display_name,
              readsAlerts: row.reads_alerts,
            });
          }
        }
        return { items };
      });
    },
    send(credential: string, body: SendAlert) {
      return withActor(database, credential, false, async (sql, principal) => {
        const reportId = commandId(
          principal,
          'safety-alert',
          body.idempotencyKey,
        );
        await command(
          sql,
          'send_safety_alert($1,$2,$3,$4,$5,$6)',
          [
            principal.sessionId,
            principal.digest,
            reportId,
            body.operationId,
            body.aboutId ?? null,
            body.body,
          ],
          reportId,
        );
        return { reportId };
      });
    },
    messages(credential: string, reportId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        const result = await sql.query<{
          message_id: string;
          author_name: string;
          is_own: boolean;
          body: string;
          sent_at: Date;
          can_post: boolean;
        }>('SELECT * FROM becomuna_auth.list_safety_alert_messages($1,$2,$3)', [
          principal.sessionId,
          principal.digest,
          reportId,
        ]);
        const first = result.rows[0];
        if (!first)
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        return {
          canPost: first.can_post,
          items: result.rows.map((row) => ({
            messageId: row.message_id,
            authorName: row.author_name,
            isOwn: row.is_own,
            body: row.body,
            sentAt: instant(row.sent_at),
          })),
        };
      });
    },
    reply(credential: string, reportId: string, body: ReplyAlert) {
      return withActor(database, credential, false, async (sql, principal) => {
        const messageId = commandId(
          principal,
          'safety-alert-reply',
          reportId,
          body.idempotencyKey,
        );
        await command(
          sql,
          'reply_safety_alert($1,$2,$3,$4,$5)',
          [
            principal.sessionId,
            principal.digest,
            reportId,
            messageId,
            body.body,
          ],
          messageId,
        );
        return { messageId };
      });
    },
    setting(credential: string, organizationId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        const result = await sql.query<{
          enabled: boolean;
          ready: boolean;
          reviewer_name: string | null;
          reviewer_role: string | null;
          reviewed_on: string | null;
        }>(
          `SELECT enabled,ready,reviewer_name,reviewer_role,reviewed_on::text
           FROM becomuna_auth.read_safety_alert_setting($1,$2,$3)`,
          [principal.sessionId, principal.digest, organizationId],
        );
        const row = result.rows[0];
        if (!row)
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        return {
          enabled: row.enabled,
          ready: row.ready,
          reviewerName: row.reviewer_name,
          reviewerRole: row.reviewer_role,
          reviewedOn: row.reviewed_on,
        };
      });
    },
    set(credential: string, organizationId: string, body: AlertSetting) {
      return withActor(database, credential, false, async (sql, principal) => {
        const reviewId = commandId(
          principal,
          'safety-alert-review',
          organizationId,
          body.idempotencyKey,
        );
        await command(
          sql,
          'set_safety_alerts($1,$2,$3,$4,$5,$6,$7,$8)',
          [
            principal.sessionId,
            principal.digest,
            organizationId,
            reviewId,
            body.enabled,
            body.reviewerName ?? null,
            body.reviewerRole ?? null,
            body.reviewedOn ?? null,
          ],
          reviewId,
        );
        return { enabled: body.enabled };
      });
    },
    reporting(credential: string, organizationId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        const result = await sql.query<{
          operation_id: string;
          operation_name: string;
          enabled: boolean;
          team_size: number;
          reviewer_name: string | null;
          reviewer_role: string | null;
          reviewed_on: string | null;
        }>(
          `SELECT operation_id,operation_name,enabled,team_size,reviewer_name,reviewer_role,reviewed_on::text
           FROM becomuna_auth.list_safety_reporting($1,$2,$3)`,
          [principal.sessionId, principal.digest, organizationId],
        );
        return {
          items: result.rows.map((row) => ({
            operationId: row.operation_id,
            operationName: row.operation_name,
            enabled: row.enabled,
            teamSize: row.team_size,
            reviewerName: row.reviewer_name,
            reviewerRole: row.reviewer_role,
            reviewedOn: row.reviewed_on,
          })),
        };
      });
    },
    setReporting(
      credential: string,
      organizationId: string,
      operationId: string,
      body: AlertSetting,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const reviewId = commandId(
          principal,
          'safety-reporting-review',
          operationId,
          body.idempotencyKey,
        );
        await command(
          sql,
          'set_safety_reporting($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            principal.sessionId,
            principal.digest,
            organizationId,
            operationId,
            reviewId,
            body.enabled,
            body.reviewerName ?? null,
            body.reviewerRole ?? null,
            body.reviewedOn ?? null,
          ],
          reviewId,
        );
        return { enabled: body.enabled };
      });
    },
  };
}
