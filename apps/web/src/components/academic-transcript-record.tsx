import {
  DirectoryTable,
  EmptyState,
  StatusBadge,
  Notice,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { RecordFileButton } from './record-file-button.js';
import { transcriptGradeLabel } from '../lib/learner-records.js';
import { formatDateTime } from '../lib/format.js';

export type AcademicTranscript =
  paths['/api/v1/academic-transcripts']['get']['responses'][200]['content']['application/json']['items'][number];

type TranscriptGrade = AcademicTranscript['snapshot']['grades'][number];

const columns: DirectoryColumn<TranscriptGrade>[] = [
  {
    id: 'class',
    title: 'Class',
    render: (row) => row.metadata?.class_title ?? row.class_id,
  },
  {
    id: 'term',
    title: 'Academic term',
    render: (row) =>
      [row.metadata?.year_name, row.metadata?.term_name]
        .filter(Boolean)
        .join(' / ') || 'Not recorded',
  },
  {
    id: 'checkpoint',
    title: 'Grade checkpoint',
    render: (row) => row.metadata?.checkpoint_title ?? 'Not recorded',
  },
  {
    id: 'grade',
    title: 'Recorded grade',
    render: (row) => transcriptGradeLabel(row.result),
  },
  {
    id: 'credits',
    title: 'Recorded credit units',
    render: (row) =>
      row.metadata
        ? (row.metadata.recorded_credit_units ?? 'Not recorded')
        : row.credits,
  },
  {
    id: 'credit-source',
    title: 'Credit evidence',
    render: (row) =>
      row.metadata?.credit_awards.length ? (
        <ul>
          {row.metadata.credit_awards.map((award) => (
            <li key={award.award_id}>
              {award.subject}: {award.credit_units}
            </li>
          ))}
        </ul>
      ) : (
        'Not recorded'
      ),
  },
];

export function AcademicTranscriptRecord({
  transcript,
  superseded,
}: {
  transcript: AcademicTranscript;
  superseded: boolean;
}) {
  const { snapshot } = transcript;
  if (!transcript.issuedAt) {
    return (
      <Notice tone="attention">
        This record has no issuance date and is not an issued transcript.
      </Notice>
    );
  }
  return (
    <div className="page-stack">
      {snapshot.metadata ? (
        <>
          <p>
            Student: <strong>{snapshot.metadata.student_name}</strong>
          </p>
          <p>Issuing institution: {snapshot.metadata.issuer_name}</p>
        </>
      ) : null}
      <p>
        Student number: <strong>{snapshot.student_number}</strong>
      </p>
      <p>Issued {formatDateTime(transcript.issuedAt)}</p>
      <RecordFileButton
        issuanceId={transcript.id}
        label="Download transcript"
      />
      <StatusBadge>
        {superseded
          ? 'Superseded in returned history'
          : transcript.supersedesId
            ? 'Corrected issuance'
            : 'Initial issuance'}
      </StatusBadge>
      <p>Issuance reference: {transcript.id}</p>
      {transcript.supersedesId ? (
        <p>Supersedes issuance: {transcript.supersedesId}</p>
      ) : null}
      <DirectoryTable
        label="Transcript coursework"
        caption="Grades and credit units recorded in this immutable issuance."
        rows={snapshot.grades}
        columns={columns}
        rowKey={(row) => row.grade_id}
        empty={<EmptyState title="No coursework recorded in this issuance" />}
      />
      {snapshot.gpa?.cumulative ? (
        <p>
          Cumulative grade point average:{' '}
          <strong>{snapshot.gpa.cumulative}</strong> over {snapshot.gpa.credits}{' '}
          credits
        </p>
      ) : null}
      <Notice tone="info">
        This is a view of the issued snapshot, not a certified document or
        graduation decision. Coursework credits exclude recognition-only awards.
        Historical snapshots may lack course, term, institution or credit
        provenance; missing historical information is not inferred.
      </Notice>
    </div>
  );
}
