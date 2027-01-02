import type { AssistantMessageBlock } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import {
  accountCalendarDestination,
  type AccountCalendarSource,
} from './personal-calendar.js';
import { timeZoneLabel } from './calendar-time.js';
import { formatDate, formatTime } from './format.js';
import { matchPath, type RecordMatch } from './record-matches.js';
import { recordPath } from './record-routes.js';
import { workKindIds, workTask, type WorkItem } from './work-items.js';

type Read<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { 'application/json': infer Body } } } };
}
  ? Body
  : never;

export type AskConversation =
  Read<'/api/v1/me/ask/conversations/{conversationId}'>;
export type AskTurn = AskConversation['turns'][number];
export type AskStage = NonNullable<AskTurn['stage']>;
export type AskAnswer = NonNullable<AskTurn['answer']>;
export type AskReference = AskAnswer['records'][number];
export type AskAppointment = NonNullable<
  NonNullable<AskAnswer['action']>['appointment']
>;
export type AskAction = NonNullable<AskAnswer['action']>;
export type AskOffer = AskAction['found'][number];
export type AskSettings = Read<'/api/v1/platform/ask-settings'>;

/** The page a work item is done on needs only what the reference carries. */
function workPath(record: AskReference): string | undefined {
  const kind = workKindIds.find((known) => known === record.kind);
  if (!kind) return undefined;
  const item: WorkItem = {
    key: `${record.kind}:${record.id ?? ''}`,
    kind,
    role: record.role as WorkItem['role'],
    urgency: 'waiting',
    recordId: record.id,
    title: record.title,
    context: null,
    state: record.state,
    count: null,
    total: null,
    dueAt: null,
    dueOn: null,
    since: null,
    personId: record.personId,
    personName: null,
    organizationId: record.organizationId,
    organizationName: null,
    operationId: record.operationId,
    classId: record.classId,
    deploymentId: record.deploymentId,
    siteId: record.siteId,
    launchId: record.launchId,
  };
  return workTask(item).href;
}

function learningPath({ kind, id, classId }: AskReference): string | undefined {
  if (kind === 'award')
    return id
      ? recordPath({ kind: 'credential', credentialId: id })
      : undefined;
  if (kind === 'assignment' && id && classId)
    return recordPath({ kind: 'assignment', classId, assignmentId: id });
  return classId
    ? recordPath({
        kind: 'class',
        classId,
        view:
          kind === 'assessment'
            ? { as: 'learner', tab: 'assessment' }
            : { as: 'learner' },
      })
    : undefined;
}

/** Where a record an answer names opens, or nothing when it has no page. */
export function askRecordPath(record: AskReference): string | undefined {
  switch (record.source) {
    case 'work':
      return workPath(record);
    case 'calendar':
      return record.id
        ? accountCalendarDestination({
            source: record.kind as AccountCalendarSource,
            id: record.id,
            sourceId: record.sourceId,
            participantId: record.participantId,
            ...(record.startsAt ? { startsAt: record.startsAt } : {}),
          })?.href
        : undefined;
    case 'learning':
      return learningPath(record);
    case 'records':
      return record.id
        ? (matchPath({
            kind: record.kind as RecordMatch['kind'],
            id: record.id,
            organizationId: record.organizationId,
            classId: record.classId,
            deploymentId: record.deploymentId,
            personId: record.personId,
            title: record.title,
            detail: null,
          }) ?? undefined)
        : undefined;
  }
}

/** The records an answer used: each page once, in the order it names them. */
export function askEvidence(answer: AskAnswer) {
  const shown = new Set<string>();
  return answer.records.flatMap((record, index) => {
    const href = askRecordPath(record);
    const same = `${href ?? ''}|${record.title}`;
    if (shown.has(same)) return [];
    shown.add(same);
    return [
      { id: String(index), label: record.title, ...(href ? { href } : {}) },
    ];
  });
}

const sourceNames: Record<AskReference['source'], string> = {
  work: 'your work list',
  calendar: 'your calendar',
  learning: 'your classes',
  records: 'record search',
};
const list = new Intl.ListFormat('en', { type: 'conjunction' });

/** What an answer could not take into account, when there is something. */
export function askLimits({ readings }: AskAnswer): string | undefined {
  const names = (matching: AskAnswer['readings']) =>
    list.format([
      ...new Set(matching.map(({ source }) => sourceNames[source])),
    ]);
  const refused = readings.filter(({ state }) => state === 'refused');
  const partial = readings.filter(
    (reading) => reading.state === 'read' && reading.partial,
  );
  return (
    [
      refused.length &&
        `You do not have access to ${names(refused)} in this workspace.`,
      partial.length && `Ask read only part of ${names(partial)}.`,
    ]
      .filter(Boolean)
      .join(' ') || undefined
  );
}

/** An appointment as people read it, on the clock it was made for. */
export function askAppointmentWords({
  title,
  startsAt,
  endsAt,
  timeZone,
}: Omit<AskAppointment, 'eventId'>) {
  const minutes = Math.round(
    (Date.parse(endsAt) - Date.parse(startsAt)) / 60_000,
  );
  const length = [
    { count: Math.floor(minutes / 60), unit: 'hour' },
    { count: minutes % 60, unit: 'minute' },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, unit }) => `${count} ${unit}${count === 1 ? '' : 's'}`)
    .join(' and ');
  const at = (moment: string) => formatTime(moment, { timeZone });
  return {
    title,
    day: formatDate(startsAt, { dateStyle: 'full', timeZone }),
    time: `${at(startsAt)} to ${at(endsAt)} (${length})`,
    zone: timeZoneLabel(timeZone),
  };
}

const stageLabels: Record<AskStage, string> = {
  understanding: 'Understanding your question…',
  work: 'Looking at your work list…',
  calendar: 'Looking at your calendar…',
  learning: 'Looking at your classes…',
  records: 'Searching records…',
  writing: 'Writing your answer…',
};

/** What is being done for a question, for the person waiting. */
export function askStageLabel(stage: AskStage | null | undefined): string {
  return stageLabels[stage ?? 'understanding'];
}

/** What a person may say is wrong with an answer. */
export const askRatingReasons: readonly {
  id: AskTurn['ratingReasons'][number];
  label: string;
}[] = [
  { id: 'wrong', label: 'Something is wrong' },
  { id: 'incomplete', label: 'Something is missing' },
  { id: 'unhelpful', label: 'It did not help' },
];

/** An answer as plain text, to paste somewhere else. */
export function askCopyText({ blocks }: AskAnswer): string {
  return blocks
    .map(({ kind, text }) => (kind === 'item' ? `- ${text}` : text))
    .join('\n');
}

export function askBlocks({ blocks }: AskAnswer): AssistantMessageBlock[] {
  return blocks.map(({ kind, text }) => ({ kind, text }));
}

const providerNames: Record<string, string> = {
  gloo: 'Gloo',
  openai: 'OpenAI',
  anthropic: 'Claude',
  gemini: 'Gemini',
  deepseek: 'DeepSeek',
  qwen: 'Qwen',
  kimi: 'Kimi',
  huggingface: 'Hugging Face',
};

export function askProviderName(provider: string): string {
  return providerNames[provider] ?? provider;
}
