import {
  Button,
  DirectoryPage,
  Drawer,
  Inline,
  Notice,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import {
  holdState,
  releaseBases,
  type CustodyHold,
  type ReleaseBasis,
} from '../lib/child-release.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

const enough = (value: unknown) => {
  const length = formText(value).trim().length;
  if (length < 15) return 'Write at least 15 characters.';
  return length > 2000 ? 'Use at most 2,000 characters.' : undefined;
};

/** Custody holds of the program, asking to lift one, and the second person's
 * decision. A view of Student services. */
export function CustodyHolds() {
  const { session } = useScopedSdk();
  const [query, setQuery] = useState('');
  const operationId = session?.workspace.operationId || '';
  const available =
    operationId &&
    session?.workspace.capabilities.includes('write_safeguarding');
  return (
    <DirectoryPage
      frameId="main-content"
      title="Custody holds"
      subtitle="Student services"
      breadcrumbs={
        <nav aria-label="Breadcrumb">
          <Link to="/student-services">Student services</Link>
        </nav>
      }
      query={query}
      onQueryChange={setQuery}
      searchLabel="Search custody holds"
      searchPlaceholder="Student name"
    >
      {available ? (
        <HoldList operationId={operationId} query={query} />
      ) : (
        <Notice tone="info">
          Select a program where you are on the safeguarding team to work with
          custody holds.
        </Notice>
      )}
    </DirectoryPage>
  );
}

function HoldList({
  operationId,
  query,
}: {
  operationId: string;
  query: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [chosenId, setChosenId] = useState<string>();
  const holds = useSdkQuery(
    `${scopeKey}:custody-holds:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/student-custody-holds', {
          headers,
          signal,
          params: { query: { operationId, limit: 99 } },
        }),
      ),
  );
  const items = holds.data?.items ?? [];
  const wanted = query.trim().toLowerCase();
  const shown = items.filter((item) =>
    `${item.givenName} ${item.familyName}`.toLowerCase().includes(wanted),
  );
  // A notification opens the hold its request is about, until it is closed.
  const requested = useSearchParams()[0].get('request');
  const [dismissed, setDismissed] = useState<string>();
  const asked =
    requested && requested !== dismissed
      ? items.find((item) => item.release?.releaseId === requested)
      : undefined;
  const chosen = items.find((item) => item.custodyHoldId === chosenId) ?? asked;
  const close = () => {
    setChosenId(undefined);
    if (requested) setDismissed(requested);
  };
  return (
    <Stack>
      <Notice tone="info">
        While a hold is in effect, staff cannot release the student to anyone.
        Lifting it takes two people on the safeguarding team: one asks and
        another approves.
      </Notice>
      {requested && requested !== dismissed && holds.data && !asked ? (
        <Notice tone="info">
          This request is already decided. Holds that are still in effect are
          listed here.
        </Notice>
      ) : null}
      {holds.data?.nextCursor ? (
        <Notice tone="attention">Only the first 99 holds are shown.</Notice>
      ) : null}
      <QueryState
        loading={
          holds.loading && !holds.data ? 'Loading custody holds.' : undefined
        }
        error={
          holds.error && !holds.data
            ? 'Custody holds could not be loaded.'
            : undefined
        }
        onRetry={() => void holds.refetch()}
      >
        <RecordList
          label="Custody holds"
          empty={
            wanted ? 'No holds match this name.' : 'No custody holds are open.'
          }
        >
          {shown.map((item) => {
            const state = holdState(item);
            const name = `${item.givenName} ${item.familyName}`;
            const action = !item.release
              ? 'Ask to lift'
              : item.release.requestedByMe
                ? 'Take back request'
                : 'Review request';
            return (
              <RecordRow
                key={item.custodyHoldId}
                title={name}
                context={item.reason}
                detail={`From ${formatDate(item.validFrom)}${item.validTo ? ` until ${formatDate(item.validTo)}` : ''}. Recorded by ${item.recordedByName}.`}
                status={
                  <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                }
                actions={
                  <Inline>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`${action}: ${name}`}
                      onClick={() => setChosenId(item.custodyHoldId)}
                    >
                      {action}
                    </Button>
                  </Inline>
                }
              />
            );
          })}
        </RecordList>
      </QueryState>
      {chosen ? (
        <HoldDrawer
          key={`${chosen.custodyHoldId}:${chosen.release?.releaseId ?? ''}`}
          operationId={operationId}
          hold={chosen}
          onDone={async () => {
            close();
            await holds.refetch();
          }}
          onClose={close}
        />
      ) : null}
    </Stack>
  );
}

function HoldDrawer({
  operationId,
  hold,
  onDone,
  onClose,
}: {
  operationId: string;
  hold: CustodyHold;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const { custodyHoldId, release } = hold;
  const name = `${hold.givenName} ${hold.familyName}`;
  if (!release)
    return (
      <Drawer
        title="Ask to lift this hold"
        description={`For ${name}. Someone else on the safeguarding team has to approve it.`}
        open
        onClose={onClose}
      >
        <OperationForm
          compact
          fields={[
            {
              name: 'basis',
              label: 'Why it can be lifted',
              type: 'select',
              required: true,
              options: Object.entries(releaseBases).map(([value, label]) => ({
                value,
                label,
              })),
            },
            {
              name: 'evidence',
              label: 'What you checked',
              description:
                'Say what you saw and when, so the other person can check it too.',
              type: 'textarea',
              required: true,
              validate: enough,
            },
          ]}
          submitLabel="Ask to lift"
          onSuccess={onDone}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/student-custody-holds/{custodyHoldId}/releases',
                {
                  headers,
                  params: { path: { custodyHoldId } },
                  body: {
                    operationId,
                    basis: formText(values['basis']) as ReleaseBasis,
                    evidence: formText(values['evidence']).trim(),
                    idempotencyKey: values.idempotencyKey,
                  },
                },
              ),
            )
          }
        />
      </Drawer>
    );
  const own = release.requestedByMe;
  return (
    <Drawer
      title={own ? 'Take back your request' : 'Review the request'}
      description={
        own
          ? `For ${name}. The hold stays in effect.`
          : `For ${name}. Check the evidence yourself before you approve.`
      }
      open
      onClose={onClose}
    >
      <Stack>
        <p>{`Reason for the hold: ${hold.reason}`}</p>
        <p>{`${release.requestedByName} asked on ${formatDateTime(release.requestedAt)}: ${releaseBases[release.basis]}.`}</p>
        <p>{release.evidence}</p>
        <OperationForm
          compact
          fields={[
            ...(own
              ? []
              : [
                  {
                    name: 'decision',
                    label: 'Decision',
                    type: 'select' as const,
                    required: true,
                    options: [
                      { value: 'approved', label: 'Approve and lift the hold' },
                      { value: 'declined', label: 'Decline and keep the hold' },
                    ],
                  },
                ]),
            {
              name: 'note',
              label: own ? 'Why you take it back' : 'What you checked',
              type: 'textarea' as const,
              required: true,
              validate: enough,
            },
          ]}
          submitLabel={own ? 'Take back request' : 'Record decision'}
          onSuccess={onDone}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/student-custody-holds/{custodyHoldId}/releases/{releaseId}/decision',
                {
                  headers,
                  params: {
                    path: { custodyHoldId, releaseId: release.releaseId },
                  },
                  body: {
                    operationId,
                    decision:
                      values['decision'] === 'approved'
                        ? 'approved'
                        : 'declined',
                    note: formText(values['note']).trim(),
                  },
                },
              ),
            )
          }
        />
      </Stack>
    </Drawer>
  );
}
