import { today, workspaceTimeZone } from '../lib/calendar-time.js';
import {
  Button,
  DirectoryTable,
  Drawer,
  EmptyState,
  Field,
  Inline,
  Input,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Select,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { downloadCsv } from '../lib/person-directory-export.js';
import { toCsv } from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { options } from '../lib/school-office.js';
import {
  letterCounts,
  letterMethods,
  letterRows,
  type DueLetter,
  type LetterLevel,
  type SentLetter,
} from '../lib/school-letters.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CarePages } from './care-pages.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { OperationForm, formText } from './operation-form.js';
import { dateField } from './school-operations.js';

const PAGE = 50;
const nameOf = (item: { givenName: string; familyName: string }) =>
  `${item.givenName} ${item.familyName}`;
const days = (count: number) => `${count} ${count === 1 ? 'day' : 'days'}`;
const views = { all: 'Every letter', not_sent: 'Not sent to anyone yet' };
type View = keyof typeof views;

/** Letters to families when a student misses a set number of days. */
export function AttendanceLetters({
  operationId,
  canWrite,
  canSetUp,
}: {
  operationId: string;
  canWrite: boolean;
  canSetUp: boolean;
}) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  const [setUp, setSetUp] = useState(false);
  const [dueOffset, setDueOffset] = useState(0);
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string>();
  const search = useDebounced(query.trim());
  const key = `${scopeKey}:attendance-letters:${operationId}`;
  const due = useSdkQuery(`${key}:due:${dueOffset}`, async (signal) =>
    unwrap(
      await client.GET('/api/v1/school-office/attendance-letters/due', {
        headers,
        signal,
        params: { query: { operationId, limit: PAGE, offset: dueOffset } },
      }),
    ),
  );
  const sent = useSdkQuery(
    `${key}:sent:${view}:${search}:${offset}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-office/attendance-letters', {
          headers,
          signal,
          params: {
            query: {
              operationId,
              view,
              limit: PAGE,
              offset,
              ...(search ? { search } : {}),
            },
          },
        }),
      ),
  );
  const refresh = [due.refetch, sent.refetch];
  const waiting = due.data?.items ?? [];
  const letters = sent.data?.items ?? [];
  const open = letters.find((item) => item.letterId === chosen);
  const send = (items: readonly DueLetter[]) => {
    const one = items.length === 1 ? items[0] : undefined;
    confirmation.open({
      title: one
        ? `Send “${one.levelName}” about ${nameOf(one)}?`
        : `Send these ${items.length} letters?`,
      description:
        'Each guardian whose relationship covers attendance gets it on their account, with an email notice. Mail or hand it to anyone else, then record that here.',
      confirmLabel: one ? 'Send letter' : 'Send letters',
      accepted: one ? 'Letter sent.' : 'Letters sent.',
      refresh,
      run: async (idempotencyKey) => {
        const result = unwrap(
          await client.POST('/api/v1/school-office/attendance-letters', {
            headers,
            body: {
              operationId,
              letters: items.map(({ enrollmentId, levelId }) => ({
                enrollmentId,
                levelId,
              })),
              idempotencyKey,
            },
          }),
        );
        if (!result.items.length)
          throw new Error(
            'These letters are no longer due. Close this and refresh the list.',
          );
        setDueOffset(0);
        return result;
      },
    });
  };
  const dueColumns: DirectoryColumn<DueLetter>[] = [
    { id: 'student', title: 'Student', render: nameOf },
    { id: 'grade', title: 'Grade', render: (row) => row.gradeLevel ?? '—' },
    { id: 'letter', title: 'Letter', render: (row) => row.levelName },
    {
      id: 'missed',
      title: 'Days missed',
      align: 'end',
      render: (row) =>
        row.excusedDays
          ? `${row.missedDays} (${row.excusedDays} excused)`
          : row.missedDays,
    },
  ];
  const sentColumns: DirectoryColumn<SentLetter>[] = [
    { id: 'student', title: 'Student', render: nameOf },
    { id: 'letter', title: 'Letter', render: (row) => row.levelName },
    { id: 'date', title: 'Date', render: (row) => formatDate(row.letterDate) },
    {
      id: 'sent',
      title: 'Sent to',
      render: (row) =>
        row.deliveries.map((item) => item.recipientName).join(', ') ||
        'Nobody yet',
    },
  ];
  return (
    <Panel
      title="Attendance letters"
      description="Letters due when a student reaches a number of days missed this school year. Each student is due the letter for the highest number they have reached."
    >
      <Stack gap="relaxed">
        {confirmation.element}
        <Inline>
          <Button
            type="button"
            variant="outline"
            onClick={() => setSetUp(true)}
          >
            {canSetUp ? 'Set up letters' : 'See the letters'}
          </Button>
          {canWrite && waiting.length > 1 ? (
            <Button type="button" onClick={() => send(waiting)}>
              {`Send ${waiting.length} letters`}
            </Button>
          ) : null}
        </Inline>
        <DirectoryTable
          label="Letters due"
          caption="Letters due now, most days first."
          rows={waiting}
          columns={dueColumns}
          rowKey={(row) => `${row.enrollmentId}:${row.levelId}`}
          rowLabel={nameOf}
          loading={due.loading && !due.data ? 'Loading letters due.' : false}
          {...(due.error instanceof Error ? { error: due.error.message } : {})}
          onRetry={() => void due.refetch()}
          rowActions={[
            {
              id: 'send',
              label: (row: DueLetter) => `Send letter about ${nameOf(row)}`,
              allowed: () => canWrite,
              onClick: (row) => send([row]),
            },
          ]}
          empty={
            <EmptyState
              title="No letters are due"
              description="Students show here when they reach a number of days you set."
            />
          }
        />
        <CarePages
          offset={dueOffset}
          size={PAGE}
          total={due.data?.total ?? 0}
          onChange={setDueOffset}
        />
        <div className="form-grid">
          <Field label="Letters to show">
            <Select
              value={view}
              onChange={(event) => {
                setView(event.target.value as View);
                setOffset(0);
              }}
            >
              {options(views).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Find a letter by student">
            <Input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setOffset(0);
              }}
            />
          </Field>
        </div>
        {sent.data?.notSent ? (
          <p>{`Not sent to anyone yet: ${sent.data.notSent}. No guardian of theirs has an account that covers attendance.`}</p>
        ) : null}
        <DirectoryTable
          label="Letters sent"
          caption="Newest first."
          rows={letters}
          columns={sentColumns}
          rowKey={(row) => row.letterId}
          rowLabel={nameOf}
          loading={sent.loading && !sent.data ? 'Loading letters.' : false}
          {...(sent.error instanceof Error
            ? { error: sent.error.message }
            : {})}
          onRetry={() => void sent.refetch()}
          rowActions={[
            {
              id: 'open',
              label: (row: SentLetter) => `Open letter about ${nameOf(row)}`,
              allowed: () => true,
              onClick: (row) => setChosen(row.letterId),
            },
          ]}
          empty={<EmptyState title="No letters here" />}
        />
        <CarePages
          offset={offset}
          size={PAGE}
          total={sent.data?.total ?? 0}
          onChange={setOffset}
        />
        {letters.length ? (
          <Inline>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                downloadCsv(
                  `attendance-letters-${today(workspaceTimeZone(session?.workspace))}.csv`,
                  toCsv(letterRows(letters)),
                )
              }
            >
              Download these letters to print
            </Button>
          </Inline>
        ) : null}
        {setUp ? (
          <LetterLevels
            operationId={operationId}
            canSetUp={canSetUp}
            onChanged={due.refetch}
            onClose={() => setSetUp(false)}
          />
        ) : null}
        {open ? (
          <LetterDrawer
            key={open.letterId}
            letter={open}
            canWrite={canWrite}
            refresh={refresh}
            onClose={() => setChosen(undefined)}
          />
        ) : null}
      </Stack>
    </Panel>
  );
}

/** A letter's words, one paragraph to a line. */
export function LetterText({ body }: { body: string }) {
  return (
    <Stack>
      {body
        .split(/\n+/)
        .filter((line) => line.trim())
        .map((line, index) => (
          <p key={index}>{line}</p>
        ))}
    </Stack>
  );
}

function LetterDrawer({
  letter,
  canWrite,
  refresh,
  onClose,
}: {
  letter: SentLetter;
  canWrite: boolean;
  refresh: readonly (() => Promise<void>)[];
  onClose: () => void;
}) {
  const { client, headers, session } = useScopedSdk();
  const params = { path: { letterId: letter.letterId } };
  const missed = `${days(letter.missedDays)} missed`;
  return (
    <Drawer
      title={nameOf(letter)}
      description={`${letter.levelName} · ${formatDate(letter.letterDate)} · ${letter.excusedDays ? `${missed}, ${letter.excusedDays} excused` : missed}`}
      open
      onClose={onClose}
    >
      <Stack>
        <LetterText body={letter.body} />
        <RecordList
          label="Sent to"
          headingLevel="h3"
          presentation="plain"
          empty="Nobody yet. Mail it or hand it over, then record that below."
        >
          {letter.deliveries.map((item) => (
            <RecordRow
              key={item.deliveryId}
              title={item.recipientName}
              detail={`${letterMethods[item.method]}, ${formatDate(item.sentOn)}`}
            />
          ))}
        </RecordList>
        {canWrite ? (
          <>
            <h3>Record another copy</h3>
            <OperationForm
              compact
              fields={[
                { name: 'recipientName', label: 'Sent to', required: true },
                {
                  name: 'method',
                  label: 'How',
                  type: 'select',
                  required: true,
                  options: options(letterMethods).filter(
                    (option) => option.value !== 'account',
                  ),
                },
                {
                  ...dateField('sentOn', 'Day sent', true),
                  initialValue: today(workspaceTimeZone(session?.workspace)),
                },
              ]}
              submitLabel="Record copy"
              successLabel="Copy recorded."
              refresh={refresh}
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/school-office/attendance-letters/{letterId}/deliveries',
                    {
                      headers,
                      params,
                      body: {
                        recipientName: formText(values['recipientName']).trim(),
                        method: formText(values['method']) as
                          'mail' | 'email' | 'in_person',
                        sentOn: formText(values['sentOn']),
                        idempotencyKey: values.idempotencyKey,
                      },
                    },
                  ),
                )
              }
            />
            <h3>Take the letter back</h3>
            <OperationForm
              compact
              fields={[
                {
                  name: 'reason',
                  label: 'Why it was a mistake',
                  description:
                    'Families stop seeing it. If the student still has this many days, the letter is due again.',
                  type: 'textarea',
                  required: true,
                },
              ]}
              submitLabel="Take back"
              submitTone="danger"
              refresh={refresh}
              onSuccess={onClose}
              onSubmit={async (values) =>
                unwrap(
                  await client.POST(
                    '/api/v1/school-office/attendance-letters/{letterId}/remove',
                    {
                      headers,
                      params,
                      body: { reason: formText(values['reason']).trim() },
                    },
                  ),
                )
              }
            />
          </>
        ) : null}
      </Stack>
    </Drawer>
  );
}

const starter =
  'To the family of {student},\n\n{student} has missed too much school this year. Days missed at {school} as of {date}: {days}.\n\nPlease call the school so we can help.\n\n{school}';

function LetterLevels({
  operationId,
  canSetUp,
  onChanged,
  onClose,
}: {
  operationId: string;
  canSetUp: boolean;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  // A new form after each letter, so the next one starts fresh.
  const [added, setAdded] = useState(0);
  const levels = useSdkQuery(
    `${scopeKey}:attendance-letter-levels:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-office/attendance-letter-levels', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  const refresh = [levels.refetch, onChanged];
  const retire = (item: LetterLevel) =>
    confirmation.open({
      title: `Stop using ${item.name}?`,
      description:
        'It is no longer due for anyone. Letters already sent are kept.',
      confirmLabel: 'Stop using',
      destructive: true,
      accepted: `${item.name} is no longer used.`,
      refresh,
      run: async () =>
        unwrap(
          await client.POST(
            '/api/v1/school-office/attendance-letter-levels/{levelId}/retire',
            { headers, params: { path: { levelId: item.levelId } } },
          ),
        ),
    });
  return (
    <Drawer
      title="Letters by days missed"
      description="Use the numbers of days and the wording your state and district require. A letter cannot be edited: stop using it and add another."
      open
      onClose={onClose}
    >
      <Stack>
        <QueryState
          state={queryView(levels, 'Loading letters.')}
          onRetry={() => void levels.refetch()}
        >
          <RecordList
            label="In use"
            headingLevel="h3"
            presentation="plain"
            empty="No letters yet."
          >
            {(levels.data?.items ?? []).map((item) => (
              <RecordRow
                key={item.levelId}
                title={item.name}
                context={`At ${days(item.days)}. ${letterCounts[item.counts]}.`}
                detail={item.body}
                {...(canSetUp
                  ? {
                      actions: (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Stop using ${item.name}`}
                          onClick={() => retire(item)}
                        >
                          Stop using
                        </Button>
                      ),
                    }
                  : {})}
              />
            ))}
          </RecordList>
        </QueryState>
        {confirmation.element}
        {canSetUp ? (
          <OperationForm
            key={added}
            compact
            draftKey={`attendance-letter-${added}`}
            fields={[
              {
                name: 'name',
                label: 'Name',
                placeholder: 'First letter',
                required: true,
              },
              {
                name: 'days',
                label: 'Days missed',
                type: 'number',
                required: true,
                validate: (value) =>
                  Number.isInteger(Number(value)) &&
                  Number(value) >= 1 &&
                  Number(value) <= 180
                    ? undefined
                    : 'Enter a number from 1 to 180.',
              },
              {
                name: 'counts',
                label: 'Days that count',
                type: 'select',
                required: true,
                initialValue: 'missed',
                options: options(letterCounts),
              },
              {
                name: 'body',
                label: 'Letter',
                description:
                  '{student}, {days}, {date} and {school} are filled in for each student.',
                type: 'textarea',
                required: true,
                initialValue: starter,
              },
            ]}
            submitLabel="Add letter"
            successLabel="Letter added."
            refresh={refresh}
            onSuccess={() => setAdded((count) => count + 1)}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/school-office/attendance-letter-levels',
                  {
                    headers,
                    body: {
                      operationId,
                      name: formText(values['name']).trim(),
                      counts: formText(
                        values['counts'],
                      ) as LetterLevel['counts'],
                      days: Number(values['days']),
                      body: formText(values['body']).trim(),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              )
            }
          />
        ) : null}
      </Stack>
    </Drawer>
  );
}
