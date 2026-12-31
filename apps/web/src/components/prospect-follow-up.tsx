import {
  Button,
  DirectoryTable,
  Drawer,
  EmptyState,
  FilterBar,
  Notice,
  Panel,
  QueryState,
  RecordFacts,
  Select,
  Stack,
  StatusBadge,
  StatusTimeline,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { formatDateTime, viewerTimeZone } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import {
  prospectState,
  sourceName,
  type Prospect,
  type ProspectRecord,
} from '../lib/prospect-summary.js';
import {
  prospectLists,
  useProspect,
  useProspects,
  useRefreshProspects,
  type ProspectList,
} from '../lib/prospects.js';
import { confirmLeave } from '../lib/unsaved-changes.js';
import { unwrap } from '../lib/api.js';
import { useUrlChoice, useUrlText } from '../lib/url-state.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CursorPages, useCursorPages } from './cursor-pages.js';
import { formatDay } from './enrollment-deferral.js';
import { OperationForm, formText } from './operation-form.js';
import { dateField } from './school-operations.js';

const listNames: Readonly<Record<ProspectList, string>> = {
  open: 'Everyone still to join',
  new: 'Not answered yet',
  due: 'To contact today',
  all: 'Everyone',
};

const askedFor = (item: {
  kind: Prospect['kind'];
  programTitle: string | null;
  eventTitle: string | null;
}) =>
  item.kind === 'event'
    ? `Signed up for ${item.eventTitle ?? 'an event'}`
    : item.kind === 'interest'
      ? `Wants to hear about ${item.programTitle ?? 'a program'}`
      : item.kind === 'website'
        ? 'Asked on your website'
        : `Asked about ${item.programTitle ?? 'a program'}`;

/** People who asked something or signed up before they applied, and what
 * happens next with each. */
export function ProspectFollowUp({ operationId }: { operationId: string }) {
  const [show, setShow] = useUrlChoice('people', prospectLists, 'open');
  const [typed, setTyped] = useUrlText('find');
  const search = useDebounced(typed.trim());
  const [opened, setOpened] = useUrlText('request', 36);
  return (
    <Panel
      title="People who asked"
      description="Questions, sign-ups and requests to hear more, from your program pages, public events and website, before anyone applies."
    >
      <Stack>
        <FilterBar
          query={typed}
          onQueryChange={setTyped}
          searchLabel="Find a person"
          searchPlaceholder="Name or email"
          filters={
            <Select
              aria-label="Which people"
              value={show}
              onChange={(event) => setShow(event.target.value as ProspectList)}
            >
              {prospectLists.map((id) => (
                <option key={id} value={id}>
                  {listNames[id]}
                </option>
              ))}
            </Select>
          }
        />
        <ProspectTable
          key={`${show}:${search}`}
          operationId={operationId}
          show={show}
          search={search}
          onOpen={setOpened}
        />
      </Stack>
      <Drawer
        title="Person who asked"
        open={Boolean(opened)}
        size="wide"
        onClose={() => confirmLeave(() => setOpened(''))}
      >
        {opened ? (
          <ProspectDetails
            key={opened}
            operationId={operationId}
            prospectId={opened}
          />
        ) : null}
      </Drawer>
    </Panel>
  );
}

function ProspectTable({
  operationId,
  show,
  search,
  onOpen,
}: {
  operationId: string;
  show: ProspectList;
  search: string;
  onOpen: (prospectId: string) => void;
}) {
  const pages = useCursorPages();
  const query = useProspects(operationId, show, search, pages.cursor);
  const columns: DirectoryColumn<Prospect>[] = [
    {
      id: 'person',
      title: 'Person',
      render: (item) => (
        <Stack gap="compact">
          <strong>{item.name}</strong>
          <span>{item.email}</span>
        </Stack>
      ),
    },
    {
      id: 'asked',
      title: 'Last asked',
      render: (item) => (
        <Stack gap="compact">
          <span>{askedFor(item)}</span>
          <span>
            {formatDateTime(item.askedAt)}
            {item.timesAsked > 1 ? `, ${item.timesAsked} times in all` : ''}
          </span>
        </Stack>
      ),
    },
    {
      id: 'from',
      title: 'Came from',
      render: (item) => sourceName({ ...item, medium: '' }),
    },
    {
      id: 'state',
      title: 'Now',
      render: (item) => {
        const state = prospectState(item);
        return <StatusBadge tone={state.tone}>{state.label}</StatusBadge>;
      },
    },
    {
      id: 'next',
      title: 'Next contact',
      render: (item) =>
        !item.nextOn ? (
          'No day set'
        ) : item.due ? (
          <StatusBadge tone="attention">
            {`${formatDay(item.nextOn)}, contact them`}
          </StatusBadge>
        ) : (
          formatDay(item.nextOn)
        ),
    },
    {
      id: 'open',
      title: 'Follow up',
      render: (item) => (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          aria-label={`Open ${item.name}`}
          onClick={() => onOpen(item.prospectId)}
        >
          Open
        </Button>
      ),
    },
  ];
  return (
    <Stack>
      <DirectoryTable
        label="People who asked"
        caption={listNames[show]}
        rows={query.error ? [] : (query.data?.items ?? [])}
        columns={columns}
        rowKey={(item) => item.prospectId}
        rowLabel={(item) => item.name}
        loading={query.loading ? 'Loading people.' : false}
        {...(query.error ? { error: 'People could not be loaded.' } : {})}
        onRetry={() => void query.refetch()}
        empty={
          <EmptyState
            title={
              search
                ? 'Nobody matches'
                : show === 'all'
                  ? 'Nobody has asked yet'
                  : 'Nobody is waiting here'
            }
            {...(show === 'all' && !search
              ? {
                  description:
                    'People appear here when they use the form on a live program page, sign up for a public event, or write from your website.',
                }
              : {})}
            kind="records"
          />
        }
      />
      <CursorPages
        pages={pages}
        nextCursor={query.data?.nextCursor}
        loading={query.loading}
      />
    </Stack>
  );
}

const contactNames = {
  email: 'Wrote an email',
  call: 'Called',
  conversation: 'Met or talked',
  note: 'Note',
} as const;
const outcomeNames = {
  contacted: 'Contacted',
  qualified: 'Likely to apply',
  closed: 'Closed, no more contact',
} as const;
const contacts = Object.keys(contactNames) as (keyof typeof contactNames)[];
const outcomes = Object.keys(outcomeNames) as (keyof typeof outcomeNames)[];

function ProspectDetails({
  operationId,
  prospectId,
}: {
  operationId: string;
  prospectId: string;
}) {
  const query = useProspect(operationId, prospectId);
  const record = query.data;
  return (
    <QueryState
      state={queryView(
        query,
        'Loading this person.',
        'This person could not be loaded. They may belong to another organization.',
      )}
      onRetry={() => void query.refetch()}
    >
      {record ? (
        <Stack gap="relaxed">
          <ProspectSummary record={record} />
          {record.mayFollow ? (
            <FollowUpForm
              operationId={operationId}
              record={record}
              refresh={query.refetch}
            />
          ) : (
            <Notice tone="info">
              You can read this. Enrollment staff record the contact.
            </Notice>
          )}
          <section>
            <h3>What they asked</h3>
            <StatusTimeline
              label="What they asked"
              timeZone={viewerTimeZone()}
              entries={record.asked.map((item) => ({
                id: item.entryId,
                title: askedFor(item),
                occurredAt: item.askedAt,
                description: (
                  <Stack gap="compact">
                    {item.message ? <p>{item.message}</p> : null}
                    <span>Came from: {sourceName(item)}</span>
                    {item.keepInformed ? (
                      <span>
                        {item.updatesStopped
                          ? 'Asked for email about the program, then stopped it.'
                          : 'Wants email when the program opens and before it closes.'}
                      </span>
                    ) : null}
                  </Stack>
                ),
              }))}
            />
          </section>
          <section>
            <h3>Your contact with them</h3>
            <StatusTimeline
              label="Your contact with them"
              emptyMessage="Nobody has recorded contact yet."
              timeZone={viewerTimeZone()}
              entries={record.followUps.map((item) => ({
                id: item.followUpId,
                title: `${contactNames[item.kind]}, by ${item.authorName}`,
                occurredAt: item.recordedAt,
                status: outcomeNames[item.status],
                description: (
                  <Stack gap="compact">
                    <p>{item.note}</p>
                    {item.nextOn ? (
                      <span>Next contact: {formatDay(item.nextOn)}</span>
                    ) : null}
                  </Stack>
                ),
              }))}
            />
          </section>
          {record.olderHidden ? (
            <Notice tone="info">
              There is more than this. The newest 100 of each are shown.
            </Notice>
          ) : null}
        </Stack>
      ) : null}
    </QueryState>
  );
}

function ProspectSummary({ record }: { record: ProspectRecord }) {
  const state = prospectState(record);
  const newest = record.asked[0];
  const about = newest?.programTitle ?? newest?.eventTitle;
  return (
    <>
      <RecordFacts
        items={[
          { label: 'Name', value: newest?.name ?? 'Not given' },
          { label: 'Email', value: record.email },
          { label: 'Now', value: state.label },
          {
            label: 'Next contact',
            value: record.nextOn ? formatDay(record.nextOn) : 'No day set',
          },
        ]}
      />
      <div className="action-row">
        <Button asChild variant="outline">
          <a
            href={`mailto:${encodeURIComponent(record.email)}${about ? `?subject=${encodeURIComponent(about)}` : ''}`}
          >
            Write to them
          </a>
        </Button>
      </div>
      <Notice tone="info">
        This opens your own email. Record below what you wrote, so others know.
      </Notice>
    </>
  );
}

function FollowUpForm({
  operationId,
  record,
  refresh,
}: {
  operationId: string;
  record: ProspectRecord;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const refreshLists = useRefreshProspects();
  return (
    <Panel title="Record a contact" headingLevel="h3">
      <OperationForm
        draftKey={`${record.prospectId}:${String(record.followUps.length)}`}
        fields={[
          {
            name: 'kind',
            label: 'What you did',
            type: 'select',
            required: true,
            options: contacts.map((value) => ({
              value,
              label: contactNames[value],
            })),
          },
          {
            name: 'status',
            label: 'Where it stands',
            type: 'select',
            required: true,
            options: outcomes.map((value) => ({
              value,
              label: outcomeNames[value],
            })),
          },
          {
            name: 'note',
            label: 'What was said',
            type: 'textarea',
            required: true,
            description: 'Only staff who handle enrollment see this.',
          },
          {
            ...dateField('nextOn', 'Contact them again on'),
            description: 'Leave empty when nothing more is planned.',
          },
        ]}
        submitLabel="Save contact"
        successLabel="Saved."
        renderResult={() => null}
        refresh={[refresh, refreshLists]}
        onSubmit={async (values) => {
          const kind = contacts.find((item) => item === values.kind);
          const status = outcomes.find((item) => item === values.status);
          if (!kind || !status)
            throw new Error('Choose what you did and where it stands.');
          const nextOn = formText(values.nextOn);
          return unwrap(
            await client.POST(
              '/api/v1/operations/{operationId}/prospects/{prospectId}/follow-ups',
              {
                headers,
                params: {
                  path: { operationId, prospectId: record.prospectId },
                },
                body: {
                  kind,
                  status,
                  note: formText(values.note).trim(),
                  ...(nextOn ? { nextOn } : {}),
                  idempotencyKey: values.idempotencyKey,
                },
              },
            ),
          );
        }}
      />
    </Panel>
  );
}
