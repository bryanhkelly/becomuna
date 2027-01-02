import {
  withCommandAttributionBoundary,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { instant, isTimeZone } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  projectionCursor,
  readProjectionCursor,
} from '../../foundation/projection-page.js';
import { newAppointment } from './ask-action.js';
import {
  changedAppointment,
  type ChangeDraft,
  type ReadAppointment,
} from './ask-appointment.js';
import {
  askActions,
  type AskActionSkill,
  type AskDraft,
  type AskDraftAction,
} from './ask-skills.js';
import {
  CALENDAR_DAYS,
  fitReadings,
  longestQuestion,
  prepareAnswer,
  prepareUnderstanding,
  type AskDraftBlock,
  type AskPlanStep,
  type AskQuestion,
  type AskSentReading,
  type AskTask,
} from './ask-task.js';
import {
  askFailures,
  isIncomplete,
  wholeAnswer,
  type AskAnswer,
  type AskFailure,
  type AskRatingReason,
  type AskReference,
  type AskStage,
} from './contracts.js';
import * as repository from './repository.js';
import type { AskStep } from './repository.js';

/** A record a source read for the person, before anything is sent. */
export interface AskFoundRecord {
  reference: AskReference;
  /** What kind of thing it is, in words. */
  what: string;
  details: Record<string, string>;
  /** Everyone it is known to be about. */
  personIds: string[];
  /** It may be about someone who is not among those people. */
  mayConcernOthers: boolean;
  /** When it ends, for what may be offered; it is not sent from here. */
  endsAt?: string;
}
export interface AskFound {
  records: AskFoundRecord[];
  facts: Record<string, string>;
  /** The figures count other people's records too. */
  factsConcernOthers: boolean;
  partial: boolean;
}
/** Reads one source as the person, through the read their own pages use. */
export type ReadAskSource = (
  credential: string,
  step: AskPlanStep,
  scope: {
    actorId: string;
    today: string;
    timeZone: string;
    organizationId: string | null;
  },
) => Promise<AskFound>;

export interface AskDispatch {
  operationKey: string;
  requestDigest: string;
  provider: string;
  model: string;
}
/** A step that gave nothing to use. */
export class AskStepError extends Error {
  constructor(
    readonly failure: Exclude<AskFailure, 'names_a_child'>,
    /** For operators only: what the provider or the output check said. */
    readonly technical: string,
    readonly dispatched: boolean,
  ) {
    super(`Ask step ${failure}`);
    this.name = 'AskStepError';
  }
}
export interface AskProviders {
  /** Every provider Becomuna can reach, and whether its key is set. */
  list(): { provider: string; connected: boolean }[];
  run<Output>(request: {
    provider: string;
    model: string;
    step: AskStep;
    actorId: string;
    organizationId: string | null;
    turnId: string;
    task: AskTask<Output>;
    /** Records the request durably; false means it was already sent. */
    claim: (dispatch: AskDispatch) => Promise<boolean>;
  }): Promise<{
    output: Output;
    model: string;
    artifactDigest: string;
    usage?: { inputTokens: number; outputTokens: number } | undefined;
  }>;
}

const plainAnswer = (answer: AskAnswer) =>
  answer.blocks.map(({ text }) => text).join('\n');

function failureOf(code: string): AskFailure {
  return Object.hasOwn(askFailures, code) ? (code as AskFailure) : 'uncertain';
}

function turnView(conversationId: string, row: repository.TurnRow) {
  const failure = row.failure === null ? null : failureOf(row.failure);
  return {
    turnId: row.turn_id,
    conversationId,
    question: row.question,
    askedAt: row.created_at.toISOString(),
    state:
      row.state === 'completed'
        ? ('ready' as const)
        : row.state === 'pending'
          ? ('working' as const)
          : row.state === 'stopped'
            ? ('stopped' as const)
            : ('failed' as const),
    stage: row.state === 'pending' ? row.stage : null,
    failure: failure && { code: failure, message: askFailures[failure] },
    answer: row.answer && wholeAnswer(row.answer),
    rating: row.rating,
    ratingReasons: row.rating_reasons,
    ratingNote: row.rating_note,
  };
}

/** The person's day where they are, as the tasks take it and as people say it. */
export function dayIn(timeZone: string, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(now)
      .map(({ type, value }) => [type, value]),
  );
  return {
    today: `${parts['year'] ?? ''}-${parts['month'] ?? ''}-${parts['day'] ?? ''}`,
    todayLabel: new Intl.DateTimeFormat('en-US', {
      timeZone,
      dateStyle: 'full',
    }).format(now),
  };
}

export function createAskService(
  database: Database,
  providers: AskProviders,
  readSource: ReadAskSource,
) {
  // Ask works in whatever workspace is selected, and with none.
  const work = <T>(
    credential: string,
    readOnly: boolean,
    run: (sql: Sql, principal: Principal) => Promise<T>,
  ) => withCommandAttributionBoundary(database, credential, readOnly, run);

  const connected = (name: string) =>
    providers.list().some((item) => item.provider === name && item.connected);

  async function readConversation(credential: string, id: string) {
    const { rows } = await work(credential, true, (sql, principal) =>
      repository.conversation(sql, principal, id),
    );
    return {
      conversationId: id,
      title: requireVisibleResult(rows).title,
      turns: rows.map((row) => turnView(id, row)),
    };
  }

  async function readTurn(
    credential: string,
    conversationId: string,
    turnId: string,
  ) {
    const { turns } = await readConversation(credential, conversationId);
    return requireVisibleResult(turns.filter((turn) => turn.turnId === turnId));
  }

  /**
   * Which texts name someone not known to be an adult. Only asked when
   * children's details may not be sent.
   */
  async function naming(credential: string, texts: string[]) {
    if (!texts.length) return [];
    const { rows } = await work(credential, true, (sql, principal) =>
      repository.textsNamingAChild(sql, principal, texts),
    );
    const { named } = requireVisibleResult(rows);
    return texts.map((_, index) => named[index] !== false);
  }

  /** Leaves out every record that is or may be about a child. */
  async function withoutChildren(
    credential: string,
    actorId: string,
    found: AskFound,
  ): Promise<AskFound> {
    const people = [
      ...new Set(found.records.flatMap((item) => item.personIds)),
    ];
    const adults = new Set([actorId]);
    if (people.length) {
      const { rows } = await work(credential, true, (sql, principal) =>
        repository.knownAdults(sql, principal, people),
      );
      for (const { id } of rows) adults.add(id);
    }
    const allowed = found.records.filter(
      (item) =>
        !item.mayConcernOthers && item.personIds.every((id) => adults.has(id)),
    );
    const named = await naming(
      credential,
      allowed.map((item) =>
        [item.reference.title, ...Object.values(item.details)].join('\n'),
      ),
    );
    const records = allowed.filter((_, index) => !named[index]);
    return {
      records,
      facts: found.factsConcernOthers ? {} : found.facts,
      factsConcernOthers: false,
      partial: found.partial || records.length < found.records.length,
    };
  }

  async function answerTurn(
    credential: string,
    turn: {
      actorId: string;
      organizationId: string | null;
      turnId: string;
      question: string;
      timeZone: string;
      provider: string;
      model: string;
      childDetails: boolean;
    },
  ): Promise<AskAnswer> {
    const { turnId, childDetails, timeZone } = turn;
    if (!connected(turn.provider))
      throw new AskStepError('unavailable', 'not_connected', false);

    const earlier = (
      await work(credential, false, (sql, principal) =>
        repository.history(sql, principal, turnId),
      )
    ).rows.map((row) => ({
      question: row.question,
      answer: plainAnswer(row.answer),
      // It asked for something missing, so the next question may complete it.
      isIncomplete: isIncomplete(row.answer),
    }));
    let history = earlier;
    if (!childDetails) {
      const [question, ...before] = await naming(credential, [
        turn.question,
        ...earlier.map((item) => `${item.question}\n${item.answer}`),
      ]);
      if (question) throw new NamesAChild();
      history = earlier.filter((_, index) => !before[index]);
    }

    const { today, todayLabel } = dayIn(timeZone);
    const context: AskQuestion = {
      turnId,
      question: turn.question,
      earlier: history,
      today,
      timeZone,
    };
    const send = async <Output>(step: AskStep, task: AskTask<Output>) => {
      const settle = (
        outcome: Parameters<typeof repository.settleDispatch>[4],
      ) =>
        work(credential, false, (sql, principal) =>
          repository.settleDispatch(sql, principal, turnId, step, outcome),
        );
      try {
        const result = await providers.run({
          provider: turn.provider,
          model: turn.model,
          step,
          actorId: turn.actorId,
          organizationId: turn.organizationId,
          turnId,
          task,
          claim: (dispatch) =>
            work(credential, false, async (sql, principal) => {
              const { rows } = await repository.claim(
                sql,
                principal,
                turnId,
                step,
                dispatch,
              );
              return rows[0]?.claimed === true;
            }),
        });
        await settle({
          state: 'completed',
          model: result.model,
          artifactDigest: result.artifactDigest,
          usage: result.usage,
        });
        return result.output;
      } catch (error) {
        if (error instanceof AskStepError && error.dispatched)
          await settle({
            state: error.failure === 'uncertain' ? 'uncertain' : 'failed',
            technicalFailure: error.technical,
          });
        throw error;
      }
    };

    // Says what is being done, and goes no further once the person stopped it.
    const begin = async (stage: AskStage) => {
      const { rows } = await work(credential, false, (sql, principal) =>
        repository.noteStage(sql, principal, turnId, stage),
      );
      if (!rows[0]?.wanted) throw new Stopped();
    };

    const plan = await send('understand', prepareUnderstanding(context));

    const references = new Map<string, AskReference>();
    const readings: AskSentReading[] = [];
    const appointments: ReadAppointment[] = [];
    const skill: AskActionSkill | null = plan.skill && askActions[plan.skill];
    const find = skill?.find;
    const steps: { step: AskPlanStep; only?: string }[] = plan.read.map(
      (step) => ({ step }),
    );
    // What an action is about is looked for in all that is ahead, whatever the
    // plan reads, so that another that fits is not missed.
    if (find)
      steps.push({
        step: {
          source: 'calendar',
          from: today,
          to: dayAfter(today, CALENDAR_DAYS - 1),
        },
        only: find.kind,
      });
    for (const { step, only } of steps) {
      await begin(step.source);
      let found: AskFound;
      try {
        found = await readSource(credential, step, {
          actorId: turn.actorId,
          today,
          timeZone,
          organizationId: turn.organizationId,
        });
      } catch (error) {
        // What the person may not read stays unread, and the answer says so.
        if (
          error instanceof ApiError &&
          (error.statusCode === 403 || error.statusCode === 404)
        ) {
          readings.push({
            source: step.source,
            state: 'refused',
            facts: {},
            found: 0,
            partial: false,
            records: [],
          });
          continue;
        }
        throw error;
      }
      if (only) {
        const before = new Set(
          appointments.map(({ reference }) => reference.id),
        );
        found.records = found.records.filter(
          ({ reference }) =>
            reference.kind === only && !before.has(reference.id),
        );
      }
      if (!childDetails)
        found = await withoutChildren(credential, turn.actorId, found);
      readings.push({
        source: step.source,
        state: 'read',
        facts: found.facts,
        found: found.records.length,
        partial: found.partial,
        records: found.records.map((item) => {
          const key = `r${references.size + 1}`;
          references.set(key, item.reference);
          if (item.endsAt && item.reference.kind === find?.kind)
            appointments.push({
              key,
              reference: item.reference,
              endsAt: item.endsAt,
            });
          return {
            key,
            what: item.what,
            title: item.reference.title,
            details: item.details,
          };
        }),
      });
    }

    await begin('writing');
    const sent = fitReadings(readings);
    const { blocks, action } = await send(
      'answer',
      prepareAnswer({ ...context, todayLabel }, sent, plan.skill),
    );
    const answer = recordedAnswer(blocks, references, sent);
    if (action)
      return withAction(answer, action, context, {
        asking: asking(turn.question, history),
        eventId: deterministicId(['ask-appointment', turnId]),
        appointments,
      });
    // Something was asked for and nothing came of it, whatever the words say.
    return plan.skill
      ? {
          ...answer,
          blocks: [...answer.blocks, ours('I have not changed anything.')],
        }
      : answer;
  }

  return {
    /** Whether the person may ask, and whether a question can be asked now. */
    async status(credential: string) {
      const row = requireVisibleResult(
        (await work(credential, true, repository.status)).rows,
      );
      return { access: row.access, available: connected(row.provider) };
    },

    async conversations(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const scope = 'ask-conversations';
      const after = readProjectionCursor(query.cursor, scope, [
        'requiredTime',
        'id',
      ]);
      const limit = query.limit ?? 50;
      const { rows } = await work(credential, true, (sql, principal) =>
        repository.conversations(sql, principal, limit + 1, after),
      );
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map((row) => ({
          conversationId: row.id,
          title: row.title,
          createdAt: row.created_at.toISOString(),
          lastAskedAt: row.last_asked_at.toISOString(),
        })),
        nextCursor:
          rows.length > limit && last
            ? projectionCursor(scope, [last.position, last.id])
            : null,
      };
    },

    conversation: readConversation,

    async deleteConversation(credential: string, id: string) {
      await work(credential, false, (sql, principal) =>
        repository.deleteConversation(sql, principal, id),
      );
    },

    /** The person's question that is being answered now, or none. */
    async currentTurn(credential: string) {
      const [row] = (await work(credential, true, repository.currentTurn)).rows;
      return {
        turn: row
          ? {
              conversationId: row.conversation_id,
              turnId: row.turn_id,
              stage: row.stage,
            }
          : null,
      };
    },

    /** Nothing more is sent for it. One already settled stays as it is. */
    async stop(credential: string, turnId: string) {
      const { conversation_id: conversationId } = requireVisibleResult(
        (
          await work(credential, false, (sql, principal) =>
            repository.stop(sql, principal, turnId),
          )
        ).rows,
      );
      return readTurn(credential, conversationId, turnId);
    },

    async rateAnswer(
      credential: string,
      turnId: string,
      change: {
        rating: 'up' | 'down' | null;
        reasons?: AskRatingReason[];
        note?: string;
      },
    ) {
      const isDown = change.rating === 'down';
      const reasons = (isDown && change.reasons) || [];
      const note = (isDown && change.note?.trim()) || null;
      await work(credential, false, (sql, principal) =>
        repository.rateAnswer(
          sql,
          principal,
          turnId,
          change.rating,
          reasons,
          note,
        ),
      );
      return {
        rating: change.rating,
        ratingReasons: reasons,
        ratingNote: note,
      };
    },

    /**
     * Answers one question. It is reserved, each request is recorded before it
     * is sent, and what came back is kept. No transaction is open while a
     * provider works, and nothing is ever sent again.
     */
    async ask(
      credential: string,
      request: {
        question: string;
        conversationId?: string;
        timeZone: string;
        idempotencyKey: string;
      },
    ) {
      const question = request.question.trim();
      if (!question || question.length > longestQuestion)
        throw new ApiError(400, 'invalid_request', 'Write a question first.', {
          fields: { question: ['Write a question first.'] },
        });
      if (!isTimeZone(request.timeZone))
        throw new ApiError(400, 'invalid_request', 'Choose a time zone.', {
          fields: { timeZone: ['Choose a time zone.'] },
        });
      const reserved = await work(credential, false, async (sql, principal) => {
        const turnId = deterministicId([
          'ask-turn',
          principal.actorPersonId,
          request.idempotencyKey,
        ]);
        const conversationId =
          request.conversationId ??
          deterministicId(['ask-conversation', turnId]);
        const row = requireVisibleResult(
          (
            await repository.reserve(sql, principal, {
              id: turnId,
              conversationId,
              isNew: !request.conversationId,
              question,
            })
          ).rows,
        );
        return {
          isReserved: row.reserved,
          conversationId,
          turn: {
            actorId: principal.actorPersonId,
            organizationId: principal.workspace.organizationId,
            turnId,
            question,
            timeZone: request.timeZone,
            provider: row.provider,
            model: row.model,
            childDetails: row.child_details,
          },
        };
      });
      const { conversationId, turn } = reserved;
      const { turnId } = turn;
      if (reserved.isReserved) {
        try {
          const answer = await answerTurn(credential, turn);
          await work(credential, false, (sql, principal) =>
            repository.complete(sql, principal, turnId, answer),
          );
        } catch (error) {
          const failure =
            error instanceof NamesAChild
              ? 'names_a_child'
              : error instanceof AskStepError
                ? error.failure
                : 'uncertain';
          await work(credential, false, (sql, principal) =>
            repository.settle(
              sql,
              principal,
              turnId,
              failure === 'uncertain' ? 'uncertain' : 'failed',
              failure,
            ),
          );
          // A fault of ours is reported as one; the question stays settled.
          if (
            !(error instanceof NamesAChild) &&
            !(error instanceof Stopped) &&
            !(error instanceof AskStepError)
          )
            throw error;
        }
      }
      return readTurn(credential, conversationId, turnId);
    },

    async settings(credential: string) {
      return settingsView(
        (await work(credential, true, repository.settings)).rows,
      );
    },

    async changeSettings(
      credential: string,
      change: {
        expectedVersion: number;
        provider: string;
        childDetails: boolean;
        models?: { provider: string; model: string | null }[];
      },
    ) {
      const rows = await work(credential, false, async (sql, principal) => {
        // Refuses anyone who is not a platform administrator first.
        const versions = (await repository.settings(sql, principal)).rows;
        const base = versions.find(
          ({ version }) => version === change.expectedVersion,
        );
        if (!base)
          throw new ApiError(
            409,
            'conflict_revision',
            'The record changed. Refresh the latest state before trying again.',
          );
        const known = providers.list();
        const models = new Map(Object.entries(base.models));
        for (const { provider, model } of change.models ?? []) {
          if (!known.some((item) => item.provider === provider))
            throw unknownProvider();
          if (model === null) models.delete(provider);
          else models.set(provider, model);
        }
        const chosen = known.find((item) => item.provider === change.provider);
        if (!chosen) throw unknownProvider();
        if (!models.has(change.provider))
          throw new ApiError(
            422,
            'provider_without_model',
            'Set a model for this provider before you choose it.',
          );
        // One that lost its key can stay while something else is changed.
        if (!chosen.connected && change.provider !== base.provider)
          throw new ApiError(
            422,
            'provider_not_connected',
            'This provider has no key on the server yet, so Ask cannot use it.',
          );
        await repository.saveSettings(sql, principal, {
          expectedVersion: change.expectedVersion,
          provider: change.provider,
          models: Object.fromEntries(models),
          childDetails: change.childDetails,
        });
        return (await repository.settings(sql, principal)).rows;
      });
      return settingsView(rows);
    },
  };

  function settingsView(rows: repository.SettingsRow[]) {
    const now = requireVisibleResult(rows);
    return {
      version: now.version,
      provider: now.provider,
      childDetails: now.child_details,
      providers: providers.list().map(({ provider, connected: isSet }) => ({
        provider,
        connected: isSet,
        model: now.models[provider] ?? null,
      })),
      changes: rows.map((row) => ({
        version: row.version,
        provider: row.provider,
        childDetails: row.child_details,
        models: Object.entries(row.models).map(([provider, model]) => ({
          provider,
          model,
        })),
        changedAt: instant(row.changed_at) ?? '',
        changedBy: row.changed_by,
      })),
    };
  }
}

class NamesAChild extends Error {}
/** The person no longer wants the answer. */
class Stopped extends Error {}

const unknownProvider = () =>
  new ApiError(400, 'invalid_request', 'Choose a provider from the list.', {
    fields: { provider: ['Choose a provider from the list.'] },
  });

/** Keeps the records the answer names, in the order it names them. */
function recordedAnswer(
  blocks: AskDraftBlock[],
  references: ReadonlyMap<string, AskReference>,
  readings: readonly AskSentReading[],
): AskAnswer {
  const cited = [...new Set(blocks.flatMap((block) => block.records))];
  return {
    blocks: blocks.map((block) => ({
      ...block,
      records: block.records.map((key) => cited.indexOf(key)),
    })),
    records: cited.flatMap((key) => references.get(key) ?? []),
    readings: readings.map(({ source, state, found, partial }) => ({
      source,
      state,
      found,
      partial,
    })),
  };
}

/** The question, with the earlier ones it completes, latest first. */
function asking(
  question: string,
  earlier: readonly { question: string; isIncomplete: boolean }[],
): string[] {
  const from = earlier.findLastIndex(({ isIncomplete }) => !isIncomplete) + 1;
  return [
    question,
    ...earlier
      .slice(from)
      .map((item) => item.question)
      .reverse(),
  ];
}

const dayAfter = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

const ours = (text: string, records: number[] = []) => ({
  kind: 'paragraph' as const,
  text,
  records,
});

const isNew = (draft: AskDraftAction): draft is AskDraft<'add_appointment'> =>
  askActions[draft.kind].rules === 'new_appointment';

/**
 * Puts what Ask offers to do into the answer, in our own words. Beside a new
 * appointment the model's words stay only when something was read, for the rest
 * of the question: with nothing read they could only repeat the offer, or claim
 * that it was done. About an appointment that is there they are left out, as
 * they could name another than the one found.
 */
function withAction(
  answer: AskAnswer,
  draft: AskDraftAction,
  { question, earlier, today, timeZone }: AskQuestion,
  known: {
    asking: string[];
    eventId: string;
    appointments: readonly ReadAppointment[];
  },
): AskAnswer {
  const context = {
    asking: known.asking,
    written: [question, ...earlier.map((item) => item.question)],
    today,
    timeZone,
    now: new Date(),
  };
  if (!isNew(draft)) {
    const { texts, action, about } = changedAppointment(
      draft satisfies ChangeDraft,
      known.appointments,
      context,
    );
    return {
      readings: answer.readings,
      blocks: texts.map((text, index) =>
        ours(text, index ? [] : about.map((_, position) => position)),
      ),
      records: about,
      ...(action ? { action } : {}),
    };
  }
  const { texts, action } = newAppointment(draft, context, known.eventId);
  return {
    ...answer,
    blocks: [
      ...texts.map((text) => ours(text)),
      ...(answer.readings.length ? answer.blocks : []),
    ],
    action,
  };
}
