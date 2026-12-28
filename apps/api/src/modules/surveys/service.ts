import { createHash } from 'node:crypto';
import {
  withAttributedPrincipal,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import {
  ApiError,
  requireMatchingField,
  requireMutationRowReceipt,
} from '../../foundation/errors.js';
import { instant } from '../../foundation/http.js';
import * as repository from './repository.js';

function surveyReceipt<T>(
  result: { rows: T[] },
  expectedId: string,
  idOf: (row: T) => string,
  name: string,
): T {
  return requireMutationRowReceipt(
    result.rows,
    expectedId,
    idOf,
    new ApiError(503, 'unavailable', `The ${name} could not be verified.`),
  );
}

function authenticatedOrganizationCommand<T>(
  database: Database,
  credential: string,
  organizationId: string,
  work: (sql: Sql) => Promise<T>,
): Promise<T> {
  return withAttributedPrincipal(
    database,
    credential,
    false,
    work,
    organizationId,
  );
}

export function createSurveyService(database: Database) {
  return {
    createDraft(
      credential: string,
      owner: string,
      body: {
        surveyId: string;
        versionId: string;
        code: string;
        title: string;
        purpose: string;
        locale: string;
      },
    ) {
      return authenticatedOrganizationCommand(
        database,
        credential,
        owner,
        async (sql) => {
          const result = await repository.createDraft(sql, { owner, ...body });
          const row = surveyReceipt(
            result,
            body.surveyId,
            (item) => item.survey_id,
            'survey draft',
          );
          requireMatchingField(
            row.version_id,
            body.versionId,
            new ApiError(
              503,
              'unavailable',
              'The survey version could not be verified.',
            ),
          );
          return {
            surveyId: row.survey_id,
            versionId: row.version_id,
            state: row.version_state,
          };
        },
      );
    },
    addQuestion(
      credential: string,
      owner: string,
      versionId: string,
      body: {
        id: string;
        key: string;
        position: number;
        prompt: string;
        kind: string;
        required: boolean;
        configuration: Record<string, unknown>;
      },
    ) {
      return authenticatedOrganizationCommand(
        database,
        credential,
        owner,
        async (sql) => {
          const result = await repository.addQuestion(sql, {
            owner,
            versionId,
            questionId: body.id,
            ...body,
          });
          const row = surveyReceipt(
            result,
            body.id,
            (item) => item.question_id,
            'survey question',
          );
          return { questionId: row.question_id, state: 'draft' as const };
        },
      );
    },
    addBranch(
      credential: string,
      owner: string,
      versionId: string,
      body: {
        id: string;
        sourceId: string;
        targetId: string;
        predicate: { op: 'equals'; value: string | number | boolean };
      },
    ) {
      return authenticatedOrganizationCommand(
        database,
        credential,
        owner,
        async (sql) => {
          const result = await repository.addBranch(sql, {
            owner,
            versionId,
            branchId: body.id,
            ...body,
          });
          const row = surveyReceipt(
            result,
            body.id,
            (item) => item.branch_id,
            'survey branch',
          );
          return { branchId: row.branch_id, state: 'draft' as const };
        },
      );
    },
    publishVersion(credential: string, owner: string, versionId: string) {
      return authenticatedOrganizationCommand(
        database,
        credential,
        owner,
        async (sql) => {
          const result = await repository.publish(sql, owner, versionId);
          const row = surveyReceipt(
            result,
            versionId,
            (item) => item.version_id,
            'survey publication',
          );
          if (row.version_state !== 'published' || !row.published_at) {
            throw new ApiError(
              503,
              'unavailable',
              'Survey publication is not confirmed.',
            );
          }
          return {
            versionId: row.version_id,
            state: row.version_state,
            publishedAt: instant(row.published_at),
          };
        },
      );
    },
    createCampaign(
      credential: string,
      owner: string,
      body: {
        id: string;
        versionId: string;
        scopeId: string;
        mode: 'identified' | 'anonymous' | 'confidential';
        startsAt: string;
        endsAt?: string | null;
        minCellSize: number;
      },
    ) {
      return authenticatedOrganizationCommand(
        database,
        credential,
        owner,
        async (sql) => {
          const result = await repository.createCampaign(sql, {
            owner,
            campaignId: body.id,
            ...body,
            endsAt: body.endsAt ?? null,
          });
          const row = surveyReceipt(
            result,
            body.id,
            (item) => item.campaign_id,
            'survey campaign',
          );
          return { campaignId: row.campaign_id, state: row.campaign_state };
        },
      );
    },
    openCampaign(credential: string, owner: string, campaignId: string) {
      return authenticatedOrganizationCommand(
        database,
        credential,
        owner,
        async (sql) => {
          const result = await repository.openCampaign(sql, owner, campaignId);
          const row = surveyReceipt(
            result,
            campaignId,
            (item) => item.campaign_id,
            'survey opening',
          );
          if (row.campaign_state !== 'open') {
            throw new ApiError(
              503,
              'unavailable',
              'Survey opening is not confirmed.',
            );
          }
          return { campaignId: row.campaign_id, state: 'open' as const };
        },
      );
    },
    inviteRecipient(
      credential: string,
      owner: string,
      campaignId: string,
      body: { id: string; recipientId: string; expiresAt: string },
    ) {
      // Login-bound invitation only. The digest is a one-way reservation
      // fingerprint, not a public bearer token nor a delivery receipt.
      const tokenDigest = createHash('sha256')
        .update(
          `ws07:login-invitation:${campaignId}:${body.id}:${body.recipientId}`,
        )
        .digest('hex');
      return authenticatedOrganizationCommand(
        database,
        credential,
        owner,
        async (sql) => {
          const result = await repository.inviteRecipient(sql, {
            owner,
            campaignId,
            invitationId: body.id,
            recipientId: body.recipientId,
            expiresAt: body.expiresAt,
            tokenDigest,
          });
          const row = surveyReceipt(
            result,
            body.id,
            (item) => item.invitation_id,
            'survey invitation',
          );
          return {
            invitationId: row.invitation_id,
            state: row.invitation_state,
          };
        },
      );
    },
    submitResponse(
      credential: string,
      campaignId: string,
      invitationId: string,
      body: {
        id: string;
        receiptKey: string;
        answers: { questionId: string; value: unknown }[];
        confidentialConsentId: string | null;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.submitResponse(sql, {
            campaignId,
            invitationId,
            responseId: body.id,
            receiptKey: body.receiptKey,
            answers: body.answers,
            confidentialConsentId: body.confidentialConsentId,
          });
          const row = surveyReceipt(
            result,
            body.id,
            (item) => item.response_id,
            'survey response',
          );
          requireMatchingField(
            row.receipt_key,
            body.receiptKey,
            new ApiError(
              503,
              'unavailable',
              'Survey receipt does not match the submitted response.',
            ),
          );
          return {
            responseId: row.response_id,
            state: row.response_state,
            receiptKey: row.receipt_key,
          };
        },
      );
    },

    myInvitationForm(credential: string, invitationId: string) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.myInvitationForm(sql, invitationId);
          const row = surveyReceipt(
            result,
            invitationId,
            (item) => item.invitation_id,
            'survey invitation form',
          );
          return {
            invitationId: row.invitation_id,
            campaignId: row.campaign_id,
            versionId: row.version_id,
            mode: row.mode,
            state: row.state,
            questions: row.questions,
            branches: row.branches,
          };
        },
      );
    },
  };
}
