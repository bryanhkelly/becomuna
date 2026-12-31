import { withAttributedPrincipal } from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import type { LaunchScope, LaunchTarget } from './contracts.js';
import { conversationSections } from './conversation-sections.js';
import type {
  ConversationContext,
  ConversationReply,
} from './conversation-task.js';
import * as conversations from './conversation-repository.js';
import { requireLaunchScope } from './service.js';
import { isStorableText } from './workspace-contracts.js';
import * as repository from './workspace-repository.js';
import type { WorkspaceCommand } from './workspace-repository.js';
import {
  launchTransactions,
  proposalView,
  readStream,
  streamDetail,
  type StreamTarget,
} from './workspace-service.js';

/**
 * Why a reply could not be produced. `uncertain` means the provider may
 * have received the request, so it must not be retried automatically.
 */
export class LaunchAssistantError extends Error {
  constructor(readonly code: 'uncertain' | 'unavailable' | 'not_dispatched') {
    super(`Launch assistant ${code}`);
    this.name = 'LaunchAssistantError';
  }
}

export interface LaunchConversationAssistant {
  readonly provider: string;
  readonly model: string;
  reply(input: {
    actorId: string;
    organizationId: string;
    context: ConversationContext;
    operationSeed: string;
    /** Records the dispatch durably; false means another caller holds it. */
    claim: (dispatch: {
      operationKey: string;
      requestDigest: string;
      provider: string;
      model: string;
    }) => Promise<boolean>;
  }): Promise<{
    reply: ConversationReply;
    operationKey: string;
    artifactDigest: string;
    model: string;
  }>;
}

/** The words inside a value, whatever its shape. */
const everyWord = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : value && typeof value === 'object'
      ? Object.values(value).map(everyWord).join(' ')
      : '';

const HISTORY = 60;
const TASK = 'launch.conversation/v1';

function sectionView(key: StreamTarget['workstream']) {
  const section = conversationSections[key];
  return {
    key,
    title: section.title,
    purpose: section.purpose,
    opening: section.opening,
  };
}

async function conversationView(
  sql: Sql,
  scope: StreamTarget,
  assistantAvailable: boolean,
) {
  const { rows } = await conversations.readConversation(
    sql,
    scope,
    scope.workstream,
    HISTORY,
  );
  const proposals = new Map<string, ReturnType<typeof proposalView>>();
  const proposalIds = [
    ...new Set(rows.flatMap((row) => row.proposal_id ?? [])),
  ];
  if (proposalIds.length > 0) {
    const found = await repository.readProposals(
      sql,
      scope,
      scope.workstream,
      proposalIds,
    );
    for (const row of found.rows) proposals.set(row.id, proposalView(row));
  }
  return {
    section: sectionView(scope.workstream),
    assistant: { available: assistantAvailable },
    workstream: await streamDetail(sql, scope),
    turns: rows.map((row) => ({
      id: row.id,
      sequence: row.sequence,
      author: row.author,
      state: row.state,
      body: row.body,
      replyTo: row.reply_to,
      failure: row.failure,
      proposal: row.proposal_id
        ? (proposals.get(row.proposal_id) ?? null)
        : null,
      createdBy: row.created_by,
      createdAt: row.created_at.toISOString(),
      settledAt: row.settled_at?.toISOString() ?? null,
    })),
  };
}

export function createLaunchConversationService(
  database: Database,
  assistant: LaunchConversationAssistant | null | undefined,
) {
  const { read, write } = launchTransactions(database);
  const available = Boolean(assistant);

  function settle(
    credential: string,
    scope: LaunchTarget,
    replyId: string,
    state: 'failed' | 'uncertain',
    failure: string,
  ) {
    return write(credential, scope, (sql, command) =>
      conversations.settleReplyFailure(sql, command, replyId, state, failure),
    );
  }

  async function answer(
    credential: string,
    scope: StreamTarget,
    replyId: string,
    actorId: string,
    context: ConversationContext,
  ) {
    if (!assistant) {
      await settle(
        credential,
        scope,
        replyId,
        'failed',
        'assistant_unavailable',
      );
      return;
    }
    let result: Awaited<ReturnType<LaunchConversationAssistant['reply']>>;
    try {
      result = await assistant.reply({
        actorId,
        organizationId: scope.organizationId,
        context,
        operationSeed: replyId,
        claim: (dispatch) =>
          write(credential, scope, async (sql, command) => {
            const { rows } = await conversations.claimReply(sql, command, {
              replyId,
              ...dispatch,
            });
            return rows[0]?.claimed === true;
          }),
      });
    } catch (error) {
      const code =
        error instanceof LaunchAssistantError ? error.code : 'uncertain';
      await settle(
        credential,
        scope,
        replyId,
        code === 'uncertain' ? 'uncertain' : 'failed',
        code === 'uncertain' ? 'provider_uncertain' : `assistant_${code}`,
      );
      return;
    }
    // The proposal is recorded on its own so that a stale brief revision
    // still leaves the reply text visible to the person.
    let proposalId: string | null = null;
    const changes = result.reply.changes;
    if (changes) {
      try {
        proposalId = await write(
          credential,
          scope,
          async (sql, command, identify) => {
            const id = identify('launch-reply-proposal', replyId);
            await repository.submitProposal(sql, command, scope.workstream, {
              id,
              baseBriefRevision: result.reply.baseBriefRevision,
              origin: 'assistant',
              changes,
              findings: result.reply.findings,
              generator: {
                provider: assistant.provider,
                model: result.model,
                task: TASK,
                inputDigest: result.reply.taskDigest,
              },
            });
            return id;
          },
        );
      } catch {
        proposalId = null;
      }
    }
    await write(credential, scope, (sql, command) =>
      conversations.completeReply(sql, command, {
        replyId,
        operationKey: result.operationKey,
        body: result.reply.reply,
        artifactDigest: result.artifactDigest,
        proposalId,
      }),
    );
  }

  return {
    /** The site's open launch, if one exists. */
    current(credential: string, scope: LaunchScope) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          const open = await conversations.findOpenLaunch(sql, scope);
          const completed = await conversations.findCompletedLaunch(sql, scope);
          return {
            launchId: open.rows[0]?.launch_id ?? null,
            completedLaunchId: completed.rows[0]?.launch_id ?? null,
          };
        },
      );
    },
    sections(credential: string, scope: LaunchTarget) {
      return read(credential, scope, async (sql) => {
        await repository.readWorkspace(sql, scope);
        return {
          assistant: { available },
          sections: Object.keys(conversationSections).map((key) =>
            sectionView(key as StreamTarget['workstream']),
          ),
        };
      });
    },
    conversation(credential: string, scope: StreamTarget) {
      return read(credential, scope, (sql) =>
        conversationView(sql, scope, available),
      );
    },
    async post(
      credential: string,
      scope: StreamTarget,
      body: { body: string; idempotencyKey: string },
    ) {
      if (!isStorableText(body.body) || body.body.trim() === '') {
        throw new ApiError(
          400,
          'invalid_request',
          'The request could not be validated.',
          {
            fields: { body: ['contains characters that cannot be stored'] },
          },
        );
      }
      const posted = await write(
        credential,
        scope,
        async (sql, command: WorkspaceCommand, identify, principal) => {
          const key = [scope.launchId, scope.workstream, body.idempotencyKey];
          const messageId = identify('launch-message', ...key);
          const replyId = identify('launch-reply', ...key);
          const stream = await readStream(sql, scope);
          const isNamed = async (texts: readonly string[]) =>
            (await conversations.findTextsNamingALearner(sql, command, texts))
              .rows[0]?.named ?? texts.map(() => true);
          if (available && (await isNamed([body.body]))[0]) {
            throw new ApiError(
              422,
              'message_names_a_learner',
              'This names someone who learns here, has applied, or belongs to their family. Take the name out: the assistant may not be told about them.',
            );
          }
          await conversations.postMessage(sql, command, scope.workstream, {
            id: messageId,
            replyId,
            body: body.body,
          });
          const { rows: turns } = await conversations.readConversation(
            sql,
            scope,
            scope.workstream,
            HISTORY,
          );
          const reply = turns.find((turn) => turn.id === replyId);
          // A replayed request whose reply already left pending is answered
          // from the record rather than asking the assistant again.
          if (reply?.state !== 'pending') return null;
          const [site] = (await conversations.readSite(sql, scope)).rows;
          if (!site)
            throw new ApiError(404, 'not_found', 'The site was not found.');
          const history = turns.filter(
            (turn) => turn.sequence < reply.sequence && turn.body !== null,
          );
          // Someone named earlier may have joined since; that is left out too.
          const fields = Object.entries(stream.fields);
          const named = await isNamed([
            ...history.map((turn) => turn.body as string),
            ...fields.map(([, field]) => everyWord(field)),
          ]);
          const context: ConversationContext = {
            launchId: scope.launchId,
            workstream: scope.workstream,
            baseBriefRevision: stream.brief_revision,
            site,
            fields: Object.fromEntries(
              fields.filter((_, index) => !named[history.length + index]),
            ),
            decidedPaths: stream.decided_paths,
            turns: history
              .filter((_, index) => !named[index])
              .map((turn) => ({
                author: turn.author,
                body: turn.body as string,
              })),
          };
          return { replyId, actorId: principal.actorPersonId, context };
        },
      );
      if (posted) {
        await answer(
          credential,
          scope,
          posted.replyId,
          posted.actorId,
          posted.context,
        );
      }
      return read(credential, scope, (sql) =>
        conversationView(sql, scope, available),
      );
    },
  };
}
