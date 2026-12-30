import {
  Button,
  DirectoryTable,
  EmptyState,
  Panel,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import {
  codeLabel,
  codeMeaning,
  codeMeanings,
  type AttendanceCode,
} from '../lib/attendance-codes.js';
import type { useAttendanceCodes } from '../lib/use-attendance-codes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

/** The school's own codes, added and retired by whoever sets up its programs. */
export function AttendanceCodesPanel({
  operationId,
  codes,
}: {
  operationId: string;
  codes: ReturnType<typeof useAttendanceCodes>;
}) {
  const { client, headers } = useScopedSdk();
  const [retiring, setRetiring] = useState<AttendanceCode>();
  // A new form after each code, so the next one starts empty.
  const [added, setAdded] = useState(0);
  const columns: DirectoryColumn<AttendanceCode>[] = [
    { id: 'code', title: 'Code', render: (row) => row.code },
    { id: 'name', title: 'Name', render: (row) => row.name },
    { id: 'meaning', title: 'Counts as', render: codeMeaning },
    {
      id: 'actions',
      title: 'Actions',
      render: (row) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`Retire ${codeLabel(row)}`}
          onClick={() => setRetiring(row)}
        >
          Retire
        </Button>
      ),
    },
  ];
  return (
    <Panel
      title="Attendance codes"
      description="Your school’s own codes, offered wherever attendance is marked. A code cannot be edited, because past days use it: retire it and add another."
    >
      <Stack>
        <DirectoryTable
          label="Codes in use"
          caption="What each code counts as."
          rows={codes.data ?? []}
          columns={columns}
          rowKey={(row) => row.codeId}
          loading={
            codes.loading && !codes.data ? 'Loading attendance codes.' : false
          }
          {...(codes.error instanceof Error
            ? { error: codes.error.message }
            : {})}
          onRetry={() => void codes.refetch()}
          empty={
            <EmptyState
              title="No codes yet"
              description="Attendance is marked as present, late, partial, absent or excused until you add some."
            />
          }
        />
        {retiring ? (
          <OperationForm
            key={retiring.codeId}
            compact
            draftKey={`retire-${retiring.codeId}`}
            fields={[]}
            submitLabel={`Retire ${codeLabel(retiring)}`}
            submitTone="danger"
            successLabel="Code retired."
            refresh={[codes.refetch]}
            onSuccess={() => setRetiring(undefined)}
            onSubmit={async () =>
              unwrap(
                await client.POST(
                  '/api/v1/school-office/attendance-codes/{codeId}/retire',
                  { headers, params: { path: { codeId: retiring.codeId } } },
                ),
              )
            }
          />
        ) : null}
        <OperationForm
          key={added}
          compact
          draftKey={`attendance-code-${added}`}
          fields={[
            {
              name: 'code',
              label: 'Code',
              description: 'Up to 4 letters or numbers, such as TU.',
              required: true,
              validate: (value) =>
                /^[A-Za-z0-9]{1,4}$/.test(formText(value).trim())
                  ? undefined
                  : 'Use 1 to 4 letters or numbers.',
            },
            {
              name: 'name',
              label: 'Name',
              description: 'What staff see, such as Tardy unexcused.',
              required: true,
              validate: (value) =>
                formText(value).trim().length > 60
                  ? 'Use at most 60 characters.'
                  : undefined,
            },
            {
              name: 'meaning',
              label: 'Counts as',
              type: 'select',
              required: true,
              options: codeMeanings.map(({ value, label }) => ({
                value,
                label,
              })),
            },
          ]}
          submitLabel="Add code"
          successLabel="Code added."
          refresh={[codes.refetch]}
          onSuccess={() => setAdded((count) => count + 1)}
          onSubmit={async (values) => {
            const meaning = codeMeanings.find(
              (option) => option.value === values['meaning'],
            );
            if (!meaning) throw new Error('Choose what the code counts as.');
            return unwrap(
              await client.POST('/api/v1/school-office/attendance-codes', {
                headers,
                body: {
                  operationId,
                  code: formText(values['code']).trim(),
                  name: formText(values['name']).trim(),
                  state: meaning.state,
                  excused: meaning.excused,
                  idempotencyKey: values.idempotencyKey,
                },
              }),
            );
          }}
        />
      </Stack>
    </Panel>
  );
}
