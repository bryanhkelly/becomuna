import {
  DirectoryTable,
  EmptyState,
  StatusBadge,
  WorkspaceNotice,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { transcriptGradeLabel } from '../lib/learner-records.js';

export type AcademicTranscript =
  paths['/api/v1/academic-transcripts']['get']['responses'][200]['content']['application/json']['items'][number];

type TranscriptGrade = AcademicTranscript['snapshot']['grades'][number];

const columns: DirectoryColumn<TranscriptGrade>[] = [
  {
    id: 'class',
    title: 'Class reference',
    render: (row) => row.class_id,
  },
  {
    id: 'grade',
    title: 'Recorded grade',
    render: (row) => transcriptGradeLabel(row.result),
  },
  {
    id: 'credits',
    title: 'Recorded credit units',
    render: (row) => row.credits,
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
      <WorkspaceNotice tone="attention">
        This record has no issuance date and is not an issued transcript.
      </WorkspaceNotice>
    );
  }
  return (
    <div className="page-stack">
      <p>
        Student number: <strong>{snapshot.student_number}</strong>
      </p>
      <p>Issued {new Date(transcript.issuedAt).toLocaleString()}</p>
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
      <WorkspaceNotice tone="info">
        This is a view of the issued snapshot, not a certified document or
        graduation decision. Class titles are not included in this snapshot.
        Zero credit units do not distinguish an unrecorded award from zero
        awarded credits.
      </WorkspaceNotice>
    </div>
  );
}
