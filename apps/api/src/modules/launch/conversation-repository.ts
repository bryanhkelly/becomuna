import type { Sql } from '../../foundation/database.js';
import type { LaunchScope, LaunchTarget } from './contracts.js';
import type { WorkspaceCommand } from './workspace-repository.js';

export interface TurnRow {
  id: string;
  created_at: Date;
  sequence: number;
  author: 'person' | 'assistant';
  state: 'pending' | 'submitted' | 'completed' | 'failed' | 'uncertain';
  body: string | null;
  reply_to: string | null;
  created_by: string;
  provider: string | null;
  model: string | null;
  proposal_id: string | null;
  failure: string | null;
  settled_at: Date | null;
}

const command = (input: WorkspaceCommand) => [
  input.sessionId,
  input.digest,
  input.organizationId,
  input.operationId,
  input.siteId,
  input.launchId,
];

export function findOpenLaunch(sql: Sql, scope: LaunchScope) {
  return sql.query<{ launch_id: string | null }>(
    'SELECT becomuna_auth.launch_find_open($1,$2,$3) AS launch_id',
    [scope.organizationId, scope.operationId, scope.siteId],
  );
}

export function findCompletedLaunch(sql: Sql, scope: LaunchScope) {
  return sql.query<{ launch_id: string | null }>(
    'SELECT becomuna_auth.launch_find_completed($1,$2,$3) AS launch_id',
    [scope.organizationId, scope.operationId, scope.siteId],
  );
}

export function readSite(sql: Sql, scope: LaunchScope) {
  return sql.query<{ name: string; kind: 'physical' | 'virtual' }>(
    'SELECT name, kind FROM becomuna_auth.get_site($1, $2)',
    [scope.organizationId, scope.siteId],
  );
}

export function readConversation(
  sql: Sql,
  scope: LaunchTarget,
  workstream: string,
  limit: number,
) {
  return sql.query<TurnRow>(
    'SELECT * FROM becomuna_auth.launch_read_conversation($1,$2,$3,$4,$5,$6)',
    [
      scope.organizationId,
      scope.operationId,
      scope.siteId,
      scope.launchId,
      workstream,
      limit,
    ],
  );
}

export function postMessage(
  sql: Sql,
  input: WorkspaceCommand,
  workstream: string,
  message: { id: string; replyId: string; body: string },
) {
  return sql.query<{ message_sequence: number; reply_sequence: number }>(
    'SELECT * FROM becomuna_auth.launch_post_conversation_message($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [...command(input), workstream, message.id, message.replyId, message.body],
  );
}

/** Which texts name a learner, an applicant or their family, in order. */
export function findTextsNamingALearner(
  sql: Sql,
  input: WorkspaceCommand,
  texts: readonly string[],
) {
  return sql.query<{ named: boolean[] }>(
    'SELECT becomuna_auth.launch_texts_naming_a_learner($1,$2,$3,$4,$5,$6,$7::text[]) AS named',
    [...command(input), texts],
  );
}

export function claimReply(
  sql: Sql,
  input: WorkspaceCommand,
  claim: {
    replyId: string;
    operationKey: string;
    requestDigest: string;
    provider: string;
    model: string;
  },
) {
  return sql.query<{ claimed: boolean }>(
    'SELECT becomuna_auth.launch_claim_conversation_reply($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS claimed',
    [
      ...command(input),
      claim.replyId,
      claim.operationKey,
      claim.requestDigest,
      claim.provider,
      claim.model,
    ],
  );
}

export function completeReply(
  sql: Sql,
  input: WorkspaceCommand,
  reply: {
    replyId: string;
    operationKey: string;
    body: string;
    artifactDigest: string;
    proposalId: string | null;
  },
) {
  return sql.query(
    'SELECT becomuna_auth.launch_complete_conversation_reply($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [
      ...command(input),
      reply.replyId,
      reply.operationKey,
      reply.body,
      reply.artifactDigest,
      reply.proposalId,
    ],
  );
}

export function settleReplyFailure(
  sql: Sql,
  input: WorkspaceCommand,
  replyId: string,
  state: 'failed' | 'uncertain',
  failure: string,
) {
  return sql.query(
    'SELECT becomuna_auth.launch_settle_conversation_reply_failure($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [...command(input), replyId, state, failure],
  );
}
