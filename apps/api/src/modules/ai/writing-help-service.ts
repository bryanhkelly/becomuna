import { withAttributedPrincipal } from '../../foundation/context.js';
import type { Principal } from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import { sha256 } from '../../foundation/semantic-identity.js';
import {
  cleanContext,
  longestDocumentText,
  longestWriting,
  ruleOf,
  sentWords,
  type WritingAction,
  type WritingContext,
  type WritingDraft,
  type WritingKind,
} from './writing-help-task.js';

/** Why there is no draft. Only `uncertain` may have cost something unseen. */
export type WritingFailure =
  'refused' | 'busy' | 'unusable' | 'unavailable' | 'uncertain';

export class WritingHelpError extends Error {
  constructor(readonly code: WritingFailure) {
    super(`Writing help ${code}`);
    this.name = 'WritingHelpError';
  }
}

export interface WritingAssistant {
  readonly provider: string;
  write(input: {
    actorId: string;
    organizationId: string;
    context: WritingContext;
    /** Records the dispatch durably; false means another caller holds it. */
    claim: (dispatch: {
      operationKey: string;
      requestDigest: string;
      provider: string;
      model: string;
    }) => Promise<boolean>;
  }): Promise<{
    draft: WritingDraft;
    operationKey: string;
    artifactDigest: string;
    usage?: { inputTokens: number; outputTokens: number } | undefined;
  }>;
}

export interface WritingDocument {
  organizationId: string;
  assetId: string;
  contentType: string;
  size: number;
  sha256: string;
}
/** The words of a stored file, or null when this kind of file can't be read. */
export type ReadDocumentText = (
  file: WritingDocument,
) => Promise<string | null>;

export interface WritingRequest {
  kind: WritingKind;
  subjectId?: string;
  operationId?: string;
  action: WritingAction;
  wanted: readonly string[];
  written: readonly { name: string; text: string }[];
  note?: string;
  idempotencyKey: string;
}

interface Recorded extends WritingDraft {
  basedOn: string[];
}
interface Row {
  id: string;
  state: 'pending' | 'submitted' | 'completed' | 'failed' | 'uncertain';
  failure: string | null;
  result: Recorded | null;
  created_at: Date;
}

const invalid = (field: string, message: string) =>
  new ApiError(400, 'invalid_request', message, {
    fields: { [field]: [message] },
  });

const audiences: Record<string, string> = {
  minors: 'children and teenagers',
  adults: 'adults',
  both: 'minors and adults',
};
const plain = (value: unknown) =>
  typeof value === 'string' ? value.replaceAll('_', ' ') : '';

/** What Program Studio already knows about the program, in plain words. */
function programFacts(configuration: Record<string, unknown>) {
  const part = (value: unknown, name: string) =>
    ((value as Record<string, unknown> | null)?.[name] ?? {}) as Record<
      string,
      unknown
    >;
  const { settings } = configuration;
  const outcomes = part(settings, 'outcomes');
  const rules = part(settings, 'rules');
  const calendar = part(settings, 'calendar');
  const admission = part(settings, 'admission');
  const credentials = Array.isArray(outcomes['credentials'])
    ? (outcomes['credentials'] as { type?: unknown }[]).map((item) =>
        plain(item.type),
      )
    : [];
  const attendance = rules['minimumAttendancePercent'];
  const facts = {
    'Program name': plain(configuration['title']),
    Description:
      typeof configuration['description'] === 'string'
        ? configuration['description']
        : '',
    'Who it is for':
      audiences[plain(part(settings, 'audience')['audience'])] ?? '',
    'What learners earn': credentials.join(', '),
    'Lowest attendance': typeof attendance === 'number' ? `${attendance}%` : '',
    'Ends with an assessment':
      rules['assessmentRequired'] === true ? 'yes' : '',
    'How it is taught': plain(calendar['deliveryMode']),
    'How often it meets': plain(calendar['pattern']),
    Starts: plain(calendar['startsOn']),
    Ends: plain(calendar['endsOn']),
    'How people join': plain(admission['admission']),
  };
  return Object.fromEntries(Object.entries(facts).filter(([, value]) => value));
}

export function createWritingHelpService(
  database: Database,
  assistant: WritingAssistant | null | undefined,
  readText: ReadDocumentText | undefined,
) {
  const work = <T>(
    credential: string,
    organizationId: string,
    readOnly: boolean,
    run: (sql: Sql, principal: Principal) => Promise<T>,
  ) =>
    withAttributedPrincipal(
      database,
      credential,
      readOnly,
      run,
      organizationId,
    );

  /** What the record itself adds: its facts, or a document's words. */
  async function resolve(
    credential: string,
    organizationId: string,
    request: WritingRequest,
  ): Promise<{
    facts: Record<string, string>;
    source: string;
    basedOn: string[];
  }> {
    const none = { facts: {}, source: '', basedOn: [] };
    const { kind, subjectId } = request;
    if (kind === 'program' && subjectId) {
      const configuration = await work(
        credential,
        organizationId,
        true,
        async (sql, principal) =>
          (
            await sql.query<{ program: Record<string, unknown> | null }>(
              'SELECT becomuna_auth.get_program_configuration($1,$2,$3,$4) AS program',
              [
                principal.sessionId,
                principal.digest,
                organizationId,
                subjectId,
              ],
            )
          ).rows[0]?.program,
      );
      if (!configuration)
        throw new ApiError(404, 'not_found', 'The program was not found.');
      const facts = programFacts(configuration);
      return {
        ...none,
        facts,
        basedOn: [
          `What Program Studio has saved: ${Object.keys(facts)
            .map((name) => name.toLowerCase())
            .join(', ')}`,
        ],
      };
    }
    if (kind !== 'document' || !subjectId) return none;
    const file = await work(
      credential,
      organizationId,
      true,
      async (sql, principal) =>
        requireVisibleResult(
          (
            await sql.query<{
              title: string;
              revision: number;
              file_id: string;
              organization_id: string;
              content_type: string;
              byte_size: number;
              sha256: string;
            }>(
              'SELECT * FROM becomuna_auth.writing_help_document($1,$2,$3,$4)',
              [
                principal.sessionId,
                principal.digest,
                organizationId,
                subjectId,
              ],
            )
          ).rows,
        ),
    );
    let whole: string | undefined;
    try {
      whole = (
        await readText?.({
          organizationId: file.organization_id,
          assetId: file.file_id,
          contentType: file.content_type,
          size: file.byte_size,
          sha256: file.sha256,
        })
      )?.trim();
    } catch {
      throw new ApiError(
        503,
        'document_unavailable',
        'The file could not be opened just now. Try again in a moment.',
      );
    }
    if (!whole)
      throw new ApiError(
        422,
        'document_not_readable',
        'The words in this file can’t be read here. Word documents and plain text files work.',
      );
    const cut = whole.length > longestDocumentText;
    return {
      ...none,
      source: whole.slice(0, longestDocumentText),
      basedOn: [
        `“${file.title}”, version ${file.revision}`,
        ...(cut
          ? [
              `Only the first ${Math.round((longestDocumentText / whole.length) * 100)}% of it, because it is long`,
            ]
          : []),
      ],
    };
  }

  function view(row: Row) {
    return {
      requestId: row.id,
      state:
        row.state === 'completed'
          ? ('ready' as const)
          : row.state === 'failed' || row.state === 'uncertain'
            ? ('failed' as const)
            : ('working' as const),
      failure: row.failure,
      drafts: row.result?.fields ?? [],
      check: row.result?.check ?? [],
      basedOn: row.result?.basedOn ?? [],
    };
  }

  const read = (credential: string, organizationId: string, id: string) =>
    work(credential, organizationId, true, async (sql, principal) => {
      const { rows } = await sql.query<Row>(
        'SELECT * FROM becomuna_auth.read_writing_help($1,$2,$3,$4)',
        [principal.sessionId, principal.digest, organizationId, id],
      );
      return view(requireVisibleResult(rows));
    });

  return {
    /** Whether a draft can be asked for now, and by which provider. */
    async status(credential: string, organizationId: string) {
      const left = await work(
        credential,
        organizationId,
        true,
        async (sql, principal) =>
          (
            await sql.query<{ left_today: number }>(
              'SELECT becomuna_auth.writing_help_left($1,$2,$3) AS left_today',
              [principal.sessionId, principal.digest, organizationId],
            )
          ).rows[0]?.left_today ?? 0,
      );
      return {
        available: Boolean(assistant),
        provider: assistant?.provider ?? null,
        left: assistant ? left : 0,
      };
    },

    read,

    async ask(
      credential: string,
      organizationId: string,
      request: WritingRequest,
    ) {
      if (!assistant)
        throw new ApiError(
          503,
          'writing_help_unavailable',
          'Writing help is not turned on here yet.',
        );
      const rule = ruleOf(request.kind);
      if (!rule.actions.includes(request.action))
        throw invalid('action', 'Choose what the draft should do.');
      if (request.kind !== 'program' && !request.subjectId)
        throw invalid('subjectId', 'Say what the draft is for.');
      const wanted = [...new Set(request.wanted)];
      if (!wanted.length || wanted.some((name) => !(name in rule.fields)))
        throw invalid('wanted', 'Choose which parts to draft.');
      const written = Object.fromEntries(
        request.written
          .filter(
            ({ name, text }) =>
              name in rule.fields &&
              !rule.fields[name]?.neverSent &&
              text.trim(),
          )
          .map(({ name, text }) => [name, text.trim()]),
      );
      const record = await resolve(credential, organizationId, request);
      const note = request.note?.trim() ?? '';
      const prepared = cleanContext({
        requestId: '',
        kind: request.kind,
        action: request.action,
        wanted,
        written,
        note,
        facts: record.facts,
        source: record.source,
      });
      const words = sentWords(prepared.context);
      if (words.length > longestWriting)
        throw new ApiError(
          422,
          'writing_too_long',
          'This is too much text for one draft. Ask about fewer parts.',
        );
      if (request.kind !== 'document') {
        if (request.action !== 'draft') {
          if (!wanted.some((name) => written[name]))
            throw invalid(
              'written',
              'Write something first, or ask for a first draft.',
            );
        } else if (!words.trim())
          throw invalid('note', 'Say in a few words what it should be about.');
      }
      const basedOn = [
        ...record.basedOn,
        ...(Object.keys(written).length ? ['What you have written here'] : []),
        ...(note ? ['Your note'] : []),
        ...(prepared.leftOut
          ? [
              'Not sent: email addresses, telephone numbers and identity numbers',
            ]
          : []),
      ];
      const inputDigest = sha256(
        JSON.stringify([
          request.kind,
          request.subjectId ?? null,
          request.action,
          wanted,
          written,
          note,
        ]),
      );

      const { context, actorId, reserved } = await work(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'writing-help',
            principal.actorPersonId,
            request.idempotencyKey,
          ]);
          const { rows } = await sql.query<{ reserved: boolean }>(
            'SELECT becomuna_auth.reserve_writing_help($1,$2,$3,$4,$5,$6,$7,$8,$9) AS reserved',
            [
              principal.sessionId,
              principal.digest,
              requestId,
              organizationId,
              request.kind,
              request.subjectId ?? null,
              request.operationId ?? null,
              inputDigest,
              words,
            ],
          );
          return {
            context: { ...prepared.context, requestId },
            actorId: principal.actorPersonId,
            reserved: rows[0]?.reserved === true,
          };
        },
      );
      const { requestId } = context;
      // Already answered, or refused because it names someone.
      if (!reserved) return read(credential, organizationId, requestId);

      const command = <T>(
        run: (sql: Sql, principal: Principal) => Promise<T>,
      ) => work(credential, organizationId, false, run);
      let result: Awaited<ReturnType<WritingAssistant['write']>>;
      try {
        result = await assistant.write({
          actorId,
          organizationId,
          context,
          claim: (dispatch) =>
            command(async (sql, principal) => {
              const { rows } = await sql.query<{ claimed: boolean }>(
                'SELECT becomuna_auth.claim_writing_help($1,$2,$3,$4,$5,$6,$7) AS claimed',
                [
                  principal.sessionId,
                  principal.digest,
                  requestId,
                  dispatch.operationKey,
                  dispatch.requestDigest,
                  dispatch.provider,
                  dispatch.model,
                ],
              );
              return rows[0]?.claimed === true;
            }),
        });
      } catch (error) {
        const code =
          error instanceof WritingHelpError ? error.code : 'uncertain';
        await command((sql, principal) =>
          sql.query(
            'SELECT becomuna_auth.settle_writing_help($1,$2,$3,$4,$5)',
            [
              principal.sessionId,
              principal.digest,
              requestId,
              code === 'uncertain' ? 'uncertain' : 'failed',
              code,
            ],
          ),
        );
        return read(credential, organizationId, requestId);
      }
      const recorded: Recorded = { ...result.draft, basedOn };
      await command((sql, principal) =>
        sql.query(
          'SELECT becomuna_auth.complete_writing_help($1,$2,$3,$4,$5::jsonb,$6,$7,$8)',
          [
            principal.sessionId,
            principal.digest,
            requestId,
            result.operationKey,
            JSON.stringify(recorded),
            result.artifactDigest,
            result.usage?.inputTokens ?? null,
            result.usage?.outputTokens ?? null,
          ],
        ),
      );
      return read(credential, organizationId, requestId);
    },
  };
}
