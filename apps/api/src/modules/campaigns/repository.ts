import type { Sql } from '../../foundation/database.js';

interface Command {
  sessionId: string;
  digest: string;
  organizationId: string;
}

export function createCampaign(
  sql: Sql,
  command: Command,
  body: { id: string; senderId: string; title: string },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.ws07_create_campaign($1, $2, $3, $4, $5, $6) AS id',
    [
      command.sessionId,
      command.digest,
      command.organizationId,
      body.id,
      body.senderId,
      body.title,
    ],
  );
}

export function scheduleCampaign(
  sql: Sql,
  command: Command,
  campaignId: string,
  body: { listId: string; scheduledAt: string },
) {
  return sql.query<{ recipient_count: number }>(
    'SELECT becomuna_auth.ws07_schedule_campaign($1, $2, $3, $4, $5, $6) AS recipient_count',
    [
      command.sessionId,
      command.digest,
      command.organizationId,
      campaignId,
      body.listId,
      body.scheduledAt,
    ],
  );
}

export function cancelCampaign(sql: Sql, command: Command, campaignId: string) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.ws07_cancel_campaign($1, $2, $3, $4) AS id',
    [command.sessionId, command.digest, command.organizationId, campaignId],
  );
}
