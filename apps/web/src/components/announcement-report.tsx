import {
  DirectoryTable,
  EmptyState,
  QueryState,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import {
  outcomeLabels,
  reachParts,
  type AnnouncementReport as Report,
} from '../lib/announcements.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { Pages } from './organization-campaigns.js';

const partLabels = { learner: 'Learner', family: 'Guardian', staff: 'Staff' };

/** Whom an announcement reached, and what became of each email and push. */
export function AnnouncementReport({
  announcementId,
}: {
  announcementId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [cursor, setCursor] = useState<string>();
  const path = { announcementId };
  const report = useSdkQuery(
    `${scopeKey}:announcement-report:${announcementId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/announcements/{announcementId}/report', {
          headers,
          signal,
          params: { path },
        }),
      ),
  );
  const people = useSdkQuery(
    `${scopeKey}:announcement-people:${announcementId}:${cursor ?? 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/announcements/{announcementId}/people', {
          headers,
          signal,
          params: {
            path,
            query: { limit: 25, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  return (
    <Stack>
      <QueryState
        loading={
          report.loading && !report.data
            ? 'Loading the delivery report.'
            : undefined
        }
        error={
          report.error
            ? requestErrorMessage(
                report.error,
                'The delivery report could not be loaded.',
              )
            : undefined
        }
        onRetry={() => void report.refetch().catch(() => undefined)}
      >
        {report.data ? <RecordFacts items={reportFacts(report.data)} /> : null}
      </QueryState>
      <DirectoryTable
        label="People told"
        caption="People who were told, by last name"
        rows={people.data?.items ?? []}
        rowKey={(item) => item.personId}
        columns={[
          { id: 'name', title: 'Name', render: (item) => item.name },
          {
            id: 'part',
            title: 'Told as',
            render: (item) => partLabels[item.part],
          },
          {
            id: 'email',
            title: 'Email',
            render: (item) => outcomeLabels[item.email],
          },
          {
            id: 'push',
            title: 'Phone or browser alert',
            render: (item) => outcomeLabels[item.push],
          },
        ]}
        state={queryView(people, 'Loading people.')}
        onRetry={() => void people.refetch()}
        empty={<EmptyState title="Nobody was told" kind="records" />}
        pagination={
          <Pages
            first={Boolean(cursor)}
            next={people.data?.nextCursor ?? undefined}
            onChange={setCursor}
          />
        }
      />
    </Stack>
  );
}

function reportFacts(report: Report) {
  const outcomes = (items: Report['email']) =>
    items
      .map(
        (item) =>
          `${outcomeLabels[item.outcome]}: ${item.people.toLocaleString()}`,
      )
      .join('. ');
  return [
    {
      label: 'Told in the app',
      value: `${report.told.toLocaleString()} (${reachParts(report)})`,
    },
    {
      label: 'Opened it or marked it read',
      value:
        report.opened === null
          ? 'Not known after it was withdrawn'
          : report.opened.toLocaleString(),
    },
    ...(report.muted
      ? [
          {
            label: 'Turned off updates from this class',
            value: report.muted.toLocaleString(),
          },
        ]
      : []),
    { label: 'Email', value: outcomes(report.email) },
    { label: 'Phone or browser alerts', value: outcomes(report.push) },
  ];
}
