import type { Principal } from '../../foundation/context.js';
import type { Sql } from '../../foundation/database.js';
import { requireMutationReceipt } from '../../foundation/errors.js';
import { uuidSchema } from '../../foundation/http.js';

export interface RubricScore {
  criterionId: string;
  points: string;
  feedback?: string;
}

export const rubricScoresSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 20,
  description:
    'One score for every criterion of the work’s rubric, adding up to the points.',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['criterionId', 'points'],
    properties: {
      criterionId: uuidSchema,
      points: {
        type: 'string',
        pattern: '^(?:0|[1-9]\\d{0,11})(?:\\.\\d{1,6})?$',
      },
      feedback: { type: 'string', maxLength: 2000 },
    },
  },
} as const;

/** Call in the transaction that recorded the grade, so both are kept or neither. */
export async function recordRubricScores(
  sql: Sql,
  principal: Principal,
  revisionId: string,
  scores: readonly RubricScore[],
) {
  const recorded = await sql.query<{ id: string }>(
    'SELECT becomuna_auth.record_rubric_scores($1, $2, $3, $4::jsonb) AS id',
    [principal.sessionId, principal.digest, revisionId, JSON.stringify(scores)],
  );
  requireMutationReceipt(recorded.rows[0]?.id, revisionId);
}
