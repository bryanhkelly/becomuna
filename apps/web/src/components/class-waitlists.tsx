import {
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  Stack,
  StatusBadge,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import {
  useClassWaitlists,
  type WaitingPerson,
} from '../lib/admission-follow-up.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CursorPages, useCursorPages } from './cursor-pages.js';
import { LearnerName } from './learner-name.js';
import { OperationForm, formText } from './operation-form.js';

const columns: DirectoryColumn<WaitingPerson>[] = [
  {
    id: 'class',
    title: 'Class',
    render: (item) => (
      <Link to={recordPath({ kind: 'class', classId: item.classId })}>
        {item.classTitle}
      </Link>
    ),
  },
  { id: 'place', title: 'Place in line', render: (item) => item.place },
  {
    id: 'person',
    title: 'Person',
    render: (item) => <LearnerName id={item.personId} name={item.personName} />,
  },
  {
    id: 'joined',
    title: 'Waiting since',
    render: (item) => formatDateTime(item.joinedAt),
  },
  {
    id: 'state',
    title: 'Status',
    render: (item) =>
      item.state === 'offered' ? (
        <StatusBadge tone="info">
          {`Seat held until ${formatDateTime(item.seatHeldUntil)}`}
        </StatusBadge>
      ) : (
        <StatusBadge tone="neutral">Waiting</StatusBadge>
      ),
  },
  {
    id: 'seats',
    title: 'Free seats in class',
    render: (item) => item.openSeats ?? 'No limit',
  },
];

/** Classes on this page with a free seat and someone waiting for it. */
export function classesWithSeatToOffer(items: readonly WaitingPerson[]) {
  const found = new Map<string, string>();
  for (const item of items)
    if (
      item.state === 'waiting' &&
      item.registrationOpen &&
      item.openSeats !== 0
    )
      found.set(item.classId, item.classTitle);
  return [...found].map(([value, label]) => ({ value, label }));
}

/** Who waits for a seat, and offering the next one. */
export function ClassWaitlists({ operationId }: { operationId: string }) {
  const { client, headers } = useScopedSdk();
  const pages = useCursorPages();
  const query = useClassWaitlists(operationId, pages.cursor);
  const items = query.error ? [] : (query.data?.items ?? []);
  const offers = classesWithSeatToOffer(items);
  return (
    <Panel
      title="Waitlists"
      description="People waiting for a seat, in the order they joined. When someone leaves, their seat is held for one day for the next person, who is told. If they do not take it, it goes to the person after them."
    >
      <Stack>
        <DirectoryTable
          label="People waiting for a class"
          caption="The person who waited longest is first in each class."
          rows={items}
          columns={columns}
          rowKey={(item) => item.waitlistId}
          rowLabel={(item) => item.personName}
          loading={query.loading ? 'Loading waitlists.' : false}
          {...(query.error ? { error: 'Waitlists could not be loaded.' } : {})}
          onRetry={() => void query.refetch()}
          empty={
            <EmptyState title="Nobody is waiting for a class" kind="records" />
          }
        />
        <CursorPages
          pages={pages}
          nextCursor={query.data?.nextCursor}
          loading={query.loading}
        />
        {offers.length ? (
          <OperationForm
            compact
            fields={[
              {
                name: 'classId',
                label: 'Class with a free seat',
                type: 'select',
                required: true,
                initialValue: offers.length === 1 ? offers[0]!.value : '',
                options: offers,
              },
              {
                name: 'days',
                label: 'Hold the seat for how many days',
                type: 'number',
                required: true,
                initialValue: 2,
                validate: (value) => {
                  const days = Number(value);
                  return Number.isInteger(days) && days >= 1 && days <= 14
                    ? undefined
                    : 'Use 1 to 14 days.';
                },
              },
            ]}
            submitLabel="Offer the seat to the next person"
            refresh={[query.refetch]}
            renderResult={(result: {
              personName: string;
              heldUntil: string;
            }) => (
              <Notice tone="success">
                {`A seat is held for ${result.personName} until ${formatDateTime(result.heldUntil)}. They have been told.`}
              </Notice>
            )}
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/classes/{classId}/seat-offers', {
                  headers,
                  params: { path: { classId: formText(values.classId) } },
                  body: {
                    days: Number(values.days),
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              )
            }
          />
        ) : null}
      </Stack>
    </Panel>
  );
}
