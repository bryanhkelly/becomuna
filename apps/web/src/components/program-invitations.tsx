import {
  ActionDialog,
  Button,
  DirectoryTable,
  EmptyState,
  FilterBar,
  Inline,
  Notice,
  Panel,
  Select,
  Stack,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { addDays, today } from '../lib/calendar-time.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { lastDayText } from '../lib/registration-dates.js';
import { readInvitees } from '../lib/invitees.js';
import {
  invitationStatuses,
  type InvitationStatus,
  type InvitedPeople,
  type ProgramInvitation,
} from '../lib/program-access.js';
import { useSdkQuery } from '../lib/query.js';
import { applicationUrl } from '../lib/share.js';
import { useDebounced } from '../lib/use-debounced.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CursorPages, useCursorPages } from './cursor-pages.js';
import { OperationForm, formText } from './operation-form.js';
import { CopyTextButton } from './share-actions.js';

const openDays = 14;
const mostPeople = 200;
const statusOrder: readonly InvitationStatus[] = [
  'sent',
  'accepted',
  'joined',
  'declined',
  'expired',
  'withdrawn',
];

const notInvited = {
  already_invited: 'already has an open invitation',
  already_accepted: 'already accepted',
  not_valid: 'the name or email address is not valid',
} as const;

/** Who is invited to a program by name and email, and inviting more people. */
export function ProgramInvitations({
  deploymentId,
  timeZone,
  byInvitation,
}: {
  deploymentId: string;
  timeZone: string;
  /** Whether the program is by invitation today. */
  byInvitation: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const pages = useCursorPages();
  const [status, setStatus] = useState<InvitationStatus | ''>('');
  const [search, setSearch] = useState('');
  const wanted = useDebounced(search.trim());
  const [withdrawing, setWithdrawing] = useState<ProgramInvitation>();
  const [done, setDone] = useState('');
  const change = useSdkMutation<unknown>();
  const path = { deploymentId };
  const list = useSdkQuery(
    `${scopeKey}:program-invitations:${deploymentId}:${status}:${wanted}:${pages.cursor ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/deployments/{deploymentId}/invitations', {
          headers,
          signal,
          params: {
            path,
            query: {
              limit: 25,
              ...(pages.cursor ? { cursor: pages.cursor } : {}),
              ...(status ? { status } : {}),
              ...(wanted ? { search: wanted } : {}),
            },
          },
        }),
      ),
  );
  const summary = useSdkQuery(
    `${scopeKey}:program-invitation-summary:${deploymentId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/deployments/{deploymentId}/invitations/summary',
          { headers, signal, params: { path } },
        ),
      ),
  );
  const refresh = [list.refetch, summary.refetch];
  const lastDay = addDays(today(timeZone), openDays);

  const resend = (item: ProgramInvitation) => {
    setDone('');
    void change.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/program-invitations/{invitationId}/resend',
            {
              headers,
              params: { path: { invitationId: item.invitationId } },
              body: { expiresOn: lastDay },
            },
          ),
        ),
      {
        intent: `resend:${item.invitationId}`,
        refresh,
        onAccepted: () => setDone(`The invitation to ${item.name} goes again.`),
      },
    );
  };
  const withdraw = (item: ProgramInvitation) => {
    setDone('');
    void change.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/program-invitations/{invitationId}/withdraw',
            {
              headers,
              params: { path: { invitationId: item.invitationId } },
            },
          ),
        ),
      {
        intent: `withdraw:${item.invitationId}`,
        refresh,
        onAccepted: () => {
          setWithdrawing(undefined);
          setDone(`The invitation to ${item.name} is withdrawn.`);
        },
      },
    );
  };

  const columns: DirectoryColumn<ProgramInvitation>[] = [
    {
      id: 'person',
      title: 'Person',
      render: (item) => (
        <Stack gap="compact">
          <strong>{item.name}</strong>
          <span>{item.email}</span>
          <span>
            Invited {formatDate(item.invitedAt, { timeZone })} by{' '}
            {item.invitedBy}
          </span>
        </Stack>
      ),
    },
    {
      id: 'status',
      title: 'Status',
      render: (item) => (
        <Stack gap="compact">
          <StatusBadge tone={invitationStatuses[item.status].tone}>
            {invitationStatuses[item.status].label}
          </StatusBadge>
          <span>
            {item.answeredAt
              ? `${item.acceptedBy ? `${item.acceptedBy}${item.personName && item.personName !== item.acceptedBy ? ` for ${item.personName}` : ''}, ` : ''}${formatDateTime(item.answeredAt, { timeZone })}`
              : item.status === 'sent'
                ? `Open through ${lastDayText(item.expiresAt, timeZone)}`
                : 'No answer'}
          </span>
          {item.status === 'sent' && item.emailState === 'not_delivered' ? (
            <span>
              The email did not arrive. Check the address, or copy the link and
              send it yourself.
            </span>
          ) : item.status === 'sent' && item.emailState === 'queued' ? (
            <span>The email is on its way.</span>
          ) : null}
        </Stack>
      ),
    },
    {
      id: 'actions',
      title: 'Actions',
      render: (item) =>
        item.mayResend || item.mayWithdraw || item.linkToken ? (
          <Inline gap="compact" wrap>
            {item.mayResend ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={change.pending}
                aria-label={`Send the invitation to ${item.name} again`}
                onClick={() => resend(item)}
              >
                Send again
              </Button>
            ) : null}
            {item.linkToken ? (
              <CopyTextButton
                text={applicationUrl(`/program-invitations/${item.linkToken}`)}
                label="Copy link"
                manualLabel={`Invitation link for ${item.name}`}
              />
            ) : null}
            {item.mayWithdraw ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={change.pending}
                aria-label={`Withdraw the invitation to ${item.name}`}
                onClick={() => {
                  change.reset();
                  setWithdrawing(item);
                }}
              >
                Withdraw
              </Button>
            ) : null}
          </Inline>
        ) : null,
    },
  ];
  const counts = summary.data;
  const invitedAtAll = counts
    ? statusOrder.some((item) => counts[item] > 0)
    : undefined;

  return (
    <Stack gap="relaxed">
      {byInvitation ? (
        <Panel
          title="Invite people"
          description="Each person gets an email with a link of their own. They sign in or create an account with that address, accept, and choose a class. You can invite somebody to enroll their child too."
        >
          <OperationForm
            compact
            fields={[
              {
                name: 'people',
                label: 'People',
                description: `One on each line: the name, a comma, then the email address. You can paste a list from a spreadsheet, up to ${mostPeople} people at a time.`,
                placeholder:
                  'Maria Lopez, maria@example.org\nJames Carter, james@example.org',
                type: 'textarea',
                required: true,
                validate: (value) => {
                  const { people, unread } = readInvitees(formText(value));
                  return unread.length
                    ? `Line ${unread.slice(0, 10).join(', ')}${unread.length > 10 ? ' and more' : ''}: write a name and an email address.`
                    : people.length > mostPeople
                      ? `This is ${people.length} people. Invite at most ${mostPeople} at a time.`
                      : undefined;
                },
              },
              {
                name: 'message',
                label: 'Your message',
                description: 'Optional. It is part of the email.',
                type: 'textarea',
                validate: (value) =>
                  formText(value).trim().length > 1000
                    ? 'Use at most 1,000 characters.'
                    : undefined,
              },
              {
                name: 'expiresOn',
                label: 'Last day to accept',
                type: 'date',
                required: true,
                initialValue: lastDay,
              },
            ]}
            submitLabel="Send invitations"
            successLabel="Done."
            refresh={refresh}
            after={({ values }) => {
              const { people } = readInvitees(formText(values['people']));
              return people.length > 1 ? (
                <p>{people.length} people on the list.</p>
              ) : null;
            }}
            renderResult={({ results }: InvitedPeople) => {
              const sent = results.filter((item) => item.outcome === 'invited');
              const others = results.filter(
                (item) => item.outcome !== 'invited',
              );
              return (
                <>
                  {sent.length ? (
                    <p>
                      {sent.length === 1
                        ? `${sent[0]!.name} is invited.`
                        : `${sent.length} people are invited.`}
                    </p>
                  ) : null}
                  {others.length ? (
                    <p>
                      Not invited:{' '}
                      {others
                        .map(
                          (item) =>
                            `${item.name || item.email || `line ${item.line}`} (${notInvited[item.outcome as keyof typeof notInvited]})`,
                        )
                        .join(', ')}
                      .
                    </p>
                  ) : null}
                </>
              );
            }}
            onSubmit={async (values) => {
              const message = formText(values.message).trim();
              return unwrap(
                await client.POST(
                  '/api/v1/deployments/{deploymentId}/invitations',
                  {
                    headers,
                    params: { path },
                    body: {
                      people: readInvitees(formText(values.people)).people,
                      ...(message ? { message } : {}),
                      expiresOn: formText(values.expiresOn),
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              );
            }}
          />
        </Panel>
      ) : null}
      {byInvitation || invitedAtAll ? (
        <Panel
          title="Invited people"
          {...(counts && invitedAtAll
            ? {
                description: statusOrder
                  .filter((item) => counts[item] > 0)
                  .map(
                    (item) =>
                      `${invitationStatuses[item].label}: ${counts[item]}`,
                  )
                  .join('. '),
              }
            : {})}
        >
          <Stack>
            {done ? (
              <Notice tone="success" announcement="polite">
                {done}
              </Notice>
            ) : null}
            {change.error && !withdrawing ? (
              <Notice tone="danger" announcement="assertive">
                {requestErrorMessage(
                  change.error,
                  'Nothing was changed. Try again.',
                )}
              </Notice>
            ) : null}
            <FilterBar
              query={search}
              onQueryChange={(value) => {
                setSearch(value);
                pages.first();
              }}
              searchLabel="Find a person"
              searchPlaceholder="Name or email"
              filters={
                <Select
                  aria-label="Status"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value as InvitationStatus | '');
                    pages.first();
                  }}
                >
                  <option value="">Everyone</option>
                  {statusOrder.map((item) => (
                    <option key={item} value={item}>
                      {invitationStatuses[item].label}
                    </option>
                  ))}
                </Select>
              }
            />
            <DirectoryTable
              label="Invited people"
              caption="The latest invitation is first."
              rows={list.error ? [] : (list.data?.items ?? [])}
              columns={columns}
              rowKey={(item) => item.invitationId}
              rowLabel={(item) => item.name}
              loading={list.loading ? 'Loading invitations.' : false}
              {...(list.error
                ? { error: 'Invitations could not be loaded.' }
                : {})}
              onRetry={() => void list.refetch()}
              empty={
                <EmptyState
                  title={
                    status || wanted
                      ? 'No invitation matches'
                      : 'Nobody is invited yet'
                  }
                  kind="records"
                />
              }
            />
            <CursorPages
              pages={pages}
              nextCursor={list.data?.nextCursor}
              loading={list.loading}
            />
          </Stack>
        </Panel>
      ) : null}
      <ActionDialog
        open={withdrawing !== undefined}
        title="Withdraw this invitation?"
        description={`${withdrawing?.name ?? 'This person'} can no longer join with it. You can invite them again later.`}
        confirmLabel="Withdraw"
        destructive
        pending={change.pending}
        onConfirm={() => {
          if (withdrawing) withdraw(withdrawing);
        }}
        onClose={() => {
          if (!change.pending) setWithdrawing(undefined);
        }}
      />
    </Stack>
  );
}
