import type { QueryResultRow } from 'pg';
import type { Principal } from '../../foundation/context.js';
import type { Sql } from '../../foundation/database.js';
import type { AskAnswer, AskRatingReason, AskStage } from './contracts.js';

type Actor = Pick<Principal, 'sessionId' | 'digest'>;
const actorOf = ({ sessionId, digest }: Actor) => [sessionId, digest];

export type AskStep = 'understand' | 'answer';

export interface StatusRow extends QueryResultRow {
  access: 'adult' | 'minor' | 'birth_date_needed';
  provider: string;
  model: string;
}
export const status = (sql: Sql, actor: Actor) =>
  sql.query<StatusRow>(
    'SELECT access, provider, model FROM becomuna_auth.ask_status($1, $2)',
    actorOf(actor),
  );

export interface ReservationRow extends QueryResultRow {
  reserved: boolean;
  provider: string;
  model: string;
  child_details: boolean;
}
export const reserve = (
  sql: Sql,
  actor: Actor,
  turn: {
    id: string;
    conversationId: string;
    isNew: boolean;
    question: string;
  },
) =>
  sql.query<ReservationRow>(
    'SELECT reserved, provider, model, child_details FROM becomuna_auth.reserve_ask_turn($1, $2, $3, $4, $5, $6)',
    [
      ...actorOf(actor),
      turn.id,
      turn.conversationId,
      turn.isNew,
      turn.question,
    ],
  );

export const history = (sql: Sql, actor: Actor, turnId: string) =>
  sql.query<{ question: string; answer: AskAnswer }>(
    'SELECT question, answer FROM becomuna_auth.ask_history($1, $2, $3)',
    [...actorOf(actor), turnId],
  );

export const textsNamingAChild = (sql: Sql, actor: Actor, texts: string[]) =>
  sql.query<{ named: boolean[] }>(
    'SELECT becomuna_auth.ask_texts_naming_a_child($1, $2, $3) AS named',
    [...actorOf(actor), texts],
  );

export const knownAdults = (sql: Sql, actor: Actor, people: string[]) =>
  sql.query<{ id: string }>(
    'SELECT id FROM becomuna_auth.ask_known_adults($1, $2, $3::uuid[]) AS id',
    [...actorOf(actor), people],
  );

export const claim = (
  sql: Sql,
  actor: Actor,
  turnId: string,
  step: AskStep,
  dispatch: {
    operationKey: string;
    requestDigest: string;
    provider: string;
    model: string;
  },
) =>
  sql.query<{ claimed: boolean }>(
    'SELECT becomuna_auth.claim_ask_dispatch($1, $2, $3, $4, $5, $6, $7, $8) AS claimed',
    [
      ...actorOf(actor),
      turnId,
      step,
      dispatch.operationKey,
      dispatch.requestDigest,
      dispatch.provider,
      dispatch.model,
    ],
  );

export const settleDispatch = (
  sql: Sql,
  actor: Actor,
  turnId: string,
  step: AskStep,
  outcome: {
    state: 'completed' | 'failed' | 'uncertain';
    technicalFailure?: string | undefined;
    model?: string | undefined;
    artifactDigest?: string | undefined;
    usage?: { inputTokens: number; outputTokens: number } | undefined;
  },
) =>
  sql.query(
    'SELECT becomuna_auth.settle_ask_dispatch($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
    [
      ...actorOf(actor),
      turnId,
      step,
      outcome.state,
      outcome.technicalFailure ?? null,
      outcome.model ?? null,
      outcome.artifactDigest ?? null,
      outcome.usage?.inputTokens ?? null,
      outcome.usage?.outputTokens ?? null,
    ],
  );

export const complete = (
  sql: Sql,
  actor: Actor,
  turnId: string,
  answer: AskAnswer,
) =>
  sql.query('SELECT becomuna_auth.complete_ask_turn($1, $2, $3, $4::jsonb)', [
    ...actorOf(actor),
    turnId,
    JSON.stringify(answer),
  ]);

export const settle = (
  sql: Sql,
  actor: Actor,
  turnId: string,
  state: 'failed' | 'uncertain',
  failure: string,
) =>
  sql.query('SELECT becomuna_auth.settle_ask_turn($1, $2, $3, $4, $5)', [
    ...actorOf(actor),
    turnId,
    state,
    failure,
  ]);

export interface ConversationRow extends QueryResultRow {
  id: string;
  title: string;
  created_at: Date;
  last_asked_at: Date;
  /** The same moment with every digit, for the next page. */
  position: string;
}
export const conversations = (
  sql: Sql,
  actor: Actor,
  limit: number,
  after: readonly (string | boolean | null)[],
) =>
  sql.query<ConversationRow>(
    `SELECT id, title, created_at, last_asked_at,
            to_char(last_asked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS position
     FROM becomuna_auth.my_ask_conversations($1, $2, $3, $4::timestamptz, $5::uuid)`,
    [...actorOf(actor), limit, after[0] ?? null, after[1] ?? null],
  );

export interface TurnRow extends QueryResultRow {
  title: string;
  turn_id: string;
  question: string;
  state: 'pending' | 'completed' | 'failed' | 'uncertain' | 'stopped';
  stage: AskStage;
  failure: string | null;
  answer: AskAnswer | null;
  created_at: Date;
  rating: 'up' | 'down' | null;
  rating_reasons: AskRatingReason[];
  rating_note: string | null;
}
export const conversation = (sql: Sql, actor: Actor, id: string) =>
  sql.query<TurnRow>(
    `SELECT title, turn_id, question, state, stage, failure, answer, created_at,
            rating, rating_reasons, rating_note
     FROM becomuna_auth.read_ask_conversation($1, $2, $3)`,
    [...actorOf(actor), id],
  );

export const deleteConversation = (sql: Sql, actor: Actor, id: string) =>
  sql.query('SELECT becomuna_auth.delete_ask_conversation($1, $2, $3)', [
    ...actorOf(actor),
    id,
  ]);

export const noteStage = (
  sql: Sql,
  actor: Actor,
  turnId: string,
  stage: AskStage,
) =>
  sql.query<{ wanted: boolean }>(
    'SELECT becomuna_auth.note_ask_stage($1, $2, $3, $4) AS wanted',
    [...actorOf(actor), turnId, stage],
  );

export const currentTurn = (sql: Sql, actor: Actor) =>
  sql.query<{ conversation_id: string; turn_id: string; stage: AskStage }>(
    'SELECT conversation_id, turn_id, stage FROM becomuna_auth.current_ask_turn($1, $2)',
    actorOf(actor),
  );

export const stop = (sql: Sql, actor: Actor, turnId: string) =>
  sql.query<{ conversation_id: string }>(
    'SELECT becomuna_auth.stop_ask_turn($1, $2, $3) AS conversation_id',
    [...actorOf(actor), turnId],
  );

export const rateAnswer = (
  sql: Sql,
  actor: Actor,
  turnId: string,
  rating: 'up' | 'down' | null,
  reasons: readonly AskRatingReason[],
  note: string | null,
) =>
  sql.query('SELECT becomuna_auth.rate_ask_answer($1, $2, $3, $4, $5, $6)', [
    ...actorOf(actor),
    turnId,
    rating,
    reasons,
    note,
  ]);

export interface SettingsRow extends QueryResultRow {
  version: number;
  provider: string;
  models: Record<string, string>;
  child_details: boolean;
  changed_at: Date;
  changed_by: string | null;
}
export const settings = (sql: Sql, actor: Actor) =>
  sql.query<SettingsRow>(
    `SELECT version, provider, models, child_details, changed_at, changed_by
     FROM becomuna_auth.read_ask_settings($1, $2)`,
    actorOf(actor),
  );

export const saveSettings = (
  sql: Sql,
  actor: Actor,
  change: {
    expectedVersion: number;
    provider: string;
    models: Record<string, string>;
    childDetails: boolean;
  },
) =>
  sql.query(
    'SELECT becomuna_auth.save_ask_settings($1, $2, $3, $4, $5::jsonb, $6)',
    [
      ...actorOf(actor),
      change.expectedVersion,
      change.provider,
      JSON.stringify(change.models),
      change.childDetails,
    ],
  );
