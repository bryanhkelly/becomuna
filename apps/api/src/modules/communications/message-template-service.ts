import type { Database } from '../../foundation/database.js';
import { withAttributedPrincipal as withActor } from '../../foundation/context.js';
import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';
import { instant } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './message-template-repository.js';

export type MessageTemplateWording = {
  name: string;
  title: string;
  body: string;
  shared: boolean;
};

/** The most one person can see: 100 shared templates and 100 of their own. */
const templateLimit = 200;

function receipt(rows: { id: string }[], templateId: string) {
  requireMutationReceipt(rows[0]?.id, templateId, {
    exact: true,
    failure: new ApiError(503, 'unavailable', 'Receipt unavailable.'),
  });
  return { templateId };
}

/** Reusable message text. The database decides who may share or change it. */
export function createMessageTemplateService(database: Database) {
  return {
    list(credential: string, organizationId: string) {
      return withActor(
        database,
        credential,
        true,
        async (sql) => {
          const { rows } = await repository.messageTemplates(
            sql,
            organizationId,
            templateLimit,
          );
          return {
            items: rows.map((row) => ({
              templateId: row.template_id,
              name: row.name,
              title: row.title,
              body: row.body,
              shared: row.shared,
              canChange: row.can_change,
              updatedAt: instant(row.updated_at),
            })),
          };
        },
        organizationId,
      );
    },

    create(
      credential: string,
      organizationId: string,
      input: MessageTemplateWording & { idempotencyKey: string },
    ) {
      const { idempotencyKey, ...template } = input;
      return withActor(
        database,
        credential,
        false,
        async (sql, principal) => {
          const templateId = deterministicId([
            'message-template',
            principal.actorPersonId,
            organizationId,
            idempotencyKey,
          ]);
          const { rows } = await repository.saveMessageTemplate(
            sql,
            [principal.sessionId, principal.digest],
            { ...template, organizationId, templateId, isNew: true },
          );
          return receipt(rows, templateId);
        },
        organizationId,
      );
    },

    update(
      credential: string,
      organizationId: string,
      templateId: string,
      template: MessageTemplateWording,
    ) {
      return withActor(
        database,
        credential,
        false,
        async (sql, principal) => {
          const { rows } = await repository.saveMessageTemplate(
            sql,
            [principal.sessionId, principal.digest],
            { ...template, organizationId, templateId, isNew: false },
          );
          return receipt(rows, templateId);
        },
        organizationId,
      );
    },

    remove(credential: string, organizationId: string, templateId: string) {
      return withActor(
        database,
        credential,
        false,
        async (sql, principal) => {
          const { rows } = await repository.removeMessageTemplate(
            sql,
            [principal.sessionId, principal.digest],
            organizationId,
            templateId,
          );
          return receipt(rows, templateId);
        },
        organizationId,
      );
    },
  };
}
