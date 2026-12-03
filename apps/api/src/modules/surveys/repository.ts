import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

/** Restricted becomuna_auth functions only, no application table grants. */
export interface SurveyDraftRow extends QueryResultRow {
  survey_id: string;
  version_id: string;
  version_state: string;
}
export interface SurveyCampaignRow extends QueryResultRow {
  campaign_id: string;
  campaign_state: string;
}
export interface SurveyVersionRow extends QueryResultRow {
  version_id: string;
  version_state: string;
  published_at: Date | null;
}
export interface SurveyInvitationRow extends QueryResultRow {
  invitation_id: string;
  invitation_state: string;
}
export interface SurveyResponseRow extends QueryResultRow {
  response_id: string;
  response_state: string;
  receipt_key: string;
}

export function createDraft(
  sql: Sql,
  input: {
    owner: string;
    surveyId: string;
    versionId: string;
    code: string;
    title: string;
    purpose: string;
    locale: string;
  },
) {
  return sql.query<SurveyDraftRow>(
    `SELECT survey_id, version_id, version_state
       FROM becomuna_auth.create_survey_draft($1,$2,$3,$4,$5,$6,$7)`,
    [
      input.owner,
      input.surveyId,
      input.versionId,
      input.code,
      input.title,
      input.purpose,
      input.locale,
    ],
  );
}

export function addQuestion(
  sql: Sql,
  input: {
    owner: string;
    versionId: string;
    questionId: string;
    key: string;
    position: number;
    prompt: string;
    kind: string;
    required: boolean;
    configuration: Record<string, unknown>;
  },
) {
  return sql.query<{ question_id: string }>(
    `SELECT becomuna_auth.add_survey_question(
      $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb
    ) AS question_id`,
    [
      input.owner,
      input.versionId,
      input.questionId,
      input.key,
      input.position,
      input.prompt,
      input.kind,
      input.required,
      JSON.stringify(input.configuration),
    ],
  );
}

export function addBranch(
  sql: Sql,
  input: {
    owner: string;
    versionId: string;
    branchId: string;
    sourceId: string;
    targetId: string;
    predicate: { op: 'equals'; value: string | number | boolean };
  },
) {
  return sql.query<{ branch_id: string }>(
    `SELECT becomuna_auth.add_survey_branch(
      $1,$2,$3,$4,$5,$6::jsonb
    ) AS branch_id`,
    [
      input.owner,
      input.versionId,
      input.branchId,
      input.sourceId,
      input.targetId,
      JSON.stringify(input.predicate),
    ],
  );
}

export function publish(sql: Sql, owner: string, versionId: string) {
  return sql.query<SurveyVersionRow>(
    `SELECT version_id, version_state, published_at
       FROM becomuna_auth.publish_survey_version($1,$2)`,
    [owner, versionId],
  );
}

export function createCampaign(
  sql: Sql,
  input: {
    owner: string;
    campaignId: string;
    versionId: string;
    scopeId: string;
    mode: 'identified' | 'anonymous' | 'confidential';
    startsAt: string;
    endsAt: string | null;
    minCellSize: number;
  },
) {
  return sql.query<SurveyCampaignRow>(
    `SELECT campaign_id, campaign_state
       FROM becomuna_auth.create_survey_campaign(
         $1,$2,$3,$4,$5,$6::timestamptz,$7::timestamptz,$8
       )`,
    [
      input.owner,
      input.campaignId,
      input.versionId,
      input.scopeId,
      input.mode,
      input.startsAt,
      input.endsAt,
      input.minCellSize,
    ],
  );
}

export function openCampaign(
  sql: Sql,
  owner: string,
  campaignId: string,
) {
  return sql.query<SurveyCampaignRow>(
    `SELECT campaign_id, campaign_state
       FROM becomuna_auth.open_survey_campaign($1,$2)`,
    [owner, campaignId],
  );
}

export function inviteRecipient(
  sql: Sql,
  input: {
    owner: string;
    campaignId: string;
    invitationId: string;
    recipientId: string;
    tokenDigest: string;
    expiresAt: string;
  },
) {
  return sql.query<SurveyInvitationRow>(
    `SELECT invitation_id, invitation_state
       FROM becomuna_auth.invite_survey_recipient(
         $1,$2,$3,$4,$5,$6::timestamptz
       )`,
    [
      input.owner,
      input.campaignId,
      input.invitationId,
      input.recipientId,
      input.tokenDigest,
      input.expiresAt,
    ],
  );
}

export function submitResponse(
  sql: Sql,
  input: {
    campaignId: string;
    invitationId: string;
    responseId: string;
    receiptKey: string;
    answers: { questionId: string; value: unknown }[];
    confidentialConsentId: string | null;
  },
) {
  return sql.query<SurveyResponseRow>(
    `SELECT response_id, response_state, receipt_key
       FROM becomuna_auth.submit_invited_survey_response(
         $1,$2,$3,$4,$5::jsonb,$6
       )`,
    [
      input.campaignId,
      input.invitationId,
      input.responseId,
      input.receiptKey,
      JSON.stringify(input.answers),
      input.confidentialConsentId,
    ],
  );
}

export interface InvitedFormRow extends QueryResultRow {
  invitation_id: string;
  campaign_id: string;
  version_id: string;
  mode: 'identified' | 'anonymous' | 'confidential';
  state: 'issued' | 'redeemed';
  questions: {
    id: string;
    key: string;
    position: number;
    prompt: string;
    kind: string;
    required: boolean;
    configuration: Record<string, unknown>;
  }[];
  branches: {
    id: string;
    sourceId: string;
    targetId: string;
    predicate: { op: 'equals'; value: string | number | boolean };
  }[];
}

export function myInvitationForm(sql: Sql, invitationId: string) {
  return sql.query<InvitedFormRow>(
    `SELECT invitation_id, campaign_id, version_id, mode, state,
            questions, branches
       FROM becomuna_auth.my_survey_invitation_form($1)`,
    [invitationId],
  );
}
