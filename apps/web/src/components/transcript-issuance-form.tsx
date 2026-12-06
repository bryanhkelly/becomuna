import {
  Button,
  EmptyState,
  Field,
  Input,
  Select,
  WorkspaceNotice,
} from '@becomuna/brentwood';
import { useId, useState } from 'react';
import type { paths } from '@becomuna/sdk';
import { formatDateTime } from '../lib/format.js';
import type { AcademicTranscript } from './academic-transcript-record.js';
import { OperationForm, formText } from './operation-form.js';
import {
  matchingAcademicStudents,
  transcriptCorrectionOptions,
} from '../lib/learner-records.js';

type Student =
  paths['/api/v1/academic-students']['get']['responses'][200]['content']['application/json']['items'][number];

type IssueInput = Omit<
  paths['/api/v1/academic-transcripts']['post']['requestBody']['content']['application/json'],
  'operationId'
>;

export function TranscriptIssuanceForm({
  students,
  transcripts,
  refreshing,
  onIssue,
  refresh,
}: {
  students: readonly Student[];
  transcripts: readonly AcademicTranscript[];
  refreshing: boolean;
  onIssue: (input: IssueInput) => Promise<unknown>;
  refresh?: readonly (() => Promise<void>)[];
}) {
  const id = useId();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const matches = matchingAcademicStudents(students, search);
  const selected = matches.find((student) => student.id === selectedId);
  const revisions = selected
    ? transcriptCorrectionOptions(transcripts, selected.id, selected.personId)
    : [];
  return (
    <div className="page-stack">
      <Field label="Find academic student">
        <Input
          id={id + '-search'}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setSelectedId('');
          }}
          placeholder="Search by student number"
        />
      </Field>
      {matches.length ? (
        <Field label="Academic student">
          <Select
            id={id + '-student'}
            value={selected?.id ?? ''}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            <option value="">Select an academic student</option>
            {matches.map((student) => (
              <option key={student.id} value={student.id}>
                {student.studentNumber} ({student.status})
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <EmptyState title="No matching academic student records" />
      )}
      {selected ? (
        <>
          <WorkspaceNotice tone="info">
            Issue for student {selected.studentNumber}. A new issuance does not
            certify graduation. To correct a prior issuance, select its
            reference below.
          </WorkspaceNotice>
          <OperationForm
            key={selected.id}
            fields={[
              {
                name: 'priorIssuanceId',
                label: 'Prior issuance (correction only)',
                type: 'select',
                options: revisions.map((revision) => ({
                  value: revision.id,
                  label: `${formatDateTime(revision.issuedAt)} — ${revision.id}`,
                })),
                description: 'Leave blank to issue a new transcript.',
              },
            ]}
            submitLabel="Issue transcript"
            successLabel="Transcript issued by the server."
            onSubmit={async (values) => {
              if (refreshing) {
                throw new Error(
                  'Academic records are refreshing. Retry once loaded.',
                );
              }
              const prior = formText(values['priorIssuanceId']);
              if (prior && !revisions.some((row) => row.id === prior)) {
                throw new Error('Select an available prior issuance.');
              }
              return onIssue({
                studentRecordId: selected.id,
                ...(prior ? { priorIssuanceId: prior } : {}),
                idempotencyKey: formText(values['idempotencyKey']),
              });
            }}
            {...(refresh ? { refresh } : {})}
            renderResult={(result) => {
              const receipt = result as { issuanceId?: string };
              return <p>Issuance reference: {receipt.issuanceId}</p>;
            }}
          />
          <Button
            variant="secondary"
            type="button"
            onClick={() => setSelectedId('')}
          >
            Clear student selection
          </Button>
        </>
      ) : null}
    </div>
  );
}
