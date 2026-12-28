import { Panel, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { transcriptGradeLabel } from '../lib/learner-records.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ReleasedFileButton } from './record-file-button.js';
import { RecordAction, RecordList } from './school-operations.js';

interface OpenedRecord {
  kind: string;
  issuedAt: string;
  issuerName: string;
  snapshot: Record<string, unknown>;
}

function grades(snapshot: Record<string, unknown>) {
  const rows = snapshot['grades'];
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
}

export function recordKindLabel(kind: string): string {
  return (
    {
      transcript: 'Transcript',
      report_card: 'Report card',
      diploma: 'Diploma',
    }[kind] ?? kind
  );
}

function OpenedRecordView({ record }: { record: OpenedRecord }) {
  const number =
    record.snapshot['student_number'] ?? record.snapshot['studentNumber'];
  return (
    <Panel title={recordKindLabel(record.kind)}>
      <p>
        Issued by {record.issuerName}, {formatDateTime(record.issuedAt)}
      </p>
      {typeof number === 'string' ? <p>Student number: {number}</p> : null}
      <ul>
        {grades(record.snapshot).map((row, index) => {
          const metadata = row['metadata'] as
            Record<string, unknown> | undefined;
          const title = metadata?.['class_title'];
          return (
            <li
              key={
                typeof row['grade_id'] === 'string' ? row['grade_id'] : index
              }
            >
              {typeof title === 'string' ? title : 'Class not recorded'}:{' '}
              {transcriptGradeLabel(row['result'])}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** Records the school released to this person. Opening one is recorded for the school. */
export function CredentialReleaseList() {
  const { client, headers, scopeKey } = useScopedSdk();
  const [opened, setOpened] = useState<Record<string, OpenedRecord>>({});
  const releases = useSdkQuery(
    `${scopeKey}:my-credential-releases`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/credential-releases', { headers, signal }),
      ),
  );
  return (
    <RecordList
      query={releases}
      items={releases.data?.items}
      empty="The school has not released a record."
    >
      {(item) => {
        const record = opened[item.id];
        return (
          <Stack key={item.id}>
            <p>
              {recordKindLabel(item.kind)}: {item.state}
              {item.expiresAt
                ? `, available until ${formatDateTime(item.expiresAt)}`
                : ''}
            </p>
            {record ? (
              <OpenedRecordView record={record} />
            ) : item.canOpen ? (
              <RecordAction
                label={`Open ${recordKindLabel(item.kind).toLowerCase()}`}
                accepted="Record opened."
                refresh={[]}
                run={async () => {
                  const result = unwrap(
                    await client.POST(
                      '/api/v1/credential-releases/{releaseId}/access',
                      {
                        headers,
                        params: { path: { releaseId: item.id } },
                        body: {},
                      },
                    ),
                  );
                  setOpened((current) => ({ ...current, [item.id]: result }));
                }}
              />
            ) : null}
            {item.canOpen && item.kind !== 'report_card' ? (
              <ReleasedFileButton
                releaseId={item.id}
                label={`Download ${recordKindLabel(item.kind).toLowerCase()}`}
              />
            ) : null}
          </Stack>
        );
      }}
    </RecordList>
  );
}
