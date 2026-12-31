import type { Sql } from '../../foundation/database.js';

type Context = readonly [sessionId: string, digest: string];

export function messageTemplates(
  sql: Sql,
  organizationId: string,
  limit: number,
) {
  return sql.query<{
    template_id: string;
    name: string;
    title: string;
    body: string;
    shared: boolean;
    can_change: boolean;
    updated_at: Date;
  }>('SELECT * FROM becomuna_auth.list_message_templates($1,$2)', [
    organizationId,
    limit,
  ]);
}

export function saveMessageTemplate(
  sql: Sql,
  context: Context,
  input: {
    organizationId: string;
    templateId: string;
    isNew: boolean;
    shared: boolean;
    name: string;
    title: string;
    body: string;
  },
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.save_message_template(
       $1,$2,$3,$4,$5,$6,$7,$8,$9) AS id`,
    [
      ...context,
      input.organizationId,
      input.templateId,
      input.isNew,
      input.shared,
      input.name,
      input.title,
      input.body,
    ],
  );
}

export function removeMessageTemplate(
  sql: Sql,
  context: Context,
  organizationId: string,
  templateId: string,
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.remove_message_template($1,$2,$3,$4) AS id',
    [...context, organizationId, templateId],
  );
}
