import { PersonalAttendancePanel } from '../components/personal-attendance-panel.js';
import { useAcademicTranscripts } from '../lib/academic-record-queries.js';
import { formatDateTime } from '../lib/format.js';
import {
  LearnerRecordsPage as BrentwoodLearnerRecordsPage,
  type LearnerTranscriptIssuance,
} from '@becomuna/brentwood/pages';
import { Link } from 'react-router-dom';
import type { AcademicTranscript } from '../components/academic-transcript-record.js';
import {
  representedRecords,
  returnedSupersededTranscripts,
  transcriptGradeLabel,
} from '../lib/learner-records.js';
import { windowState } from '../lib/collection-view.js';
import { useSession } from '../lib/session.js';

const navigation = (
  <p>
    <Link to="/learning">Back to My Learning</Link>
  </p>
);

/** One issued snapshot in the page's transcript contract; missing provenance reads "Not recorded". */
function transcriptIssuance(
  transcript: AcademicTranscript,
  superseded: boolean,
): LearnerTranscriptIssuance {
  const { snapshot } = transcript;
  return {
    id: transcript.id,
    ...(transcript.issuedAt
      ? { issued: formatDateTime(transcript.issuedAt) }
      : {}),
    ...(snapshot.metadata
      ? {
          student: snapshot.metadata.student_name,
          issuer: snapshot.metadata.issuer_name,
        }
      : {}),
    studentNumber: snapshot.student_number,
    status: superseded
      ? 'Superseded in returned history'
      : transcript.supersedesId
        ? 'Corrected issuance'
        : 'Initial issuance',
    reference: transcript.id,
    ...(transcript.supersedesId ? { supersedes: transcript.supersedesId } : {}),
    coursework: snapshot.grades.map((row) => ({
      id: row.grade_id,
      className: row.metadata?.class_title ?? row.class_id,
      term:
        [row.metadata?.year_name, row.metadata?.term_name]
          .filter(Boolean)
          .join(' / ') || 'Not recorded',
      checkpoint: row.metadata?.checkpoint_title ?? 'Not recorded',
      grade: transcriptGradeLabel(row.result),
      credits: String(
        row.metadata
          ? (row.metadata.recorded_credit_units ?? 'Not recorded')
          : row.credits,
      ),
      creditEvidence: (row.metadata?.credit_awards ?? []).map(
        (award) => `${award.subject}: ${award.credit_units}`,
      ),
    })),
  };
}

function TranscriptRecords({
  operationId,
  learnerId,
  subtitle,
}: {
  operationId: string;
  learnerId: string;
  subtitle: string;
}) {
  const records = useAcademicTranscripts(operationId, 50);
  const items = representedRecords(records.data?.items ?? [], learnerId)
    .filter((item) => item.issuedAt)
    .sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? ''));
  const superseded = returnedSupersededTranscripts(items);
  return (
    <BrentwoodLearnerRecordsPage
      frameId="main-content"
      view="transcripts"
      subtitle={subtitle}
      navigation={navigation}
      state={windowState(
        records,
        [],
        records.data?.complete === false
          ? 'Additional issued records may exist beyond this bounded history.'
          : undefined,
      )}
      onRetry={() => void records.refetch().catch(() => undefined)}
      transcripts={items.map((item) =>
        transcriptIssuance(item, superseded.has(item.id)),
      )}
    />
  );
}

export function LearnerRecordsPage({
  view,
}: {
  view: 'attendance' | 'transcripts';
}) {
  const { session, operationId } = useSession();
  const learnerId = session?.context.representedPersonId;
  const subtitle = session
    ? `${session.context.givenName} ${session.context.familyName}`
    : 'Selected account context';
  if (view === 'attendance')
    return (
      <BrentwoodLearnerRecordsPage
        frameId="main-content"
        view="attendance"
        subtitle={subtitle}
        navigation={navigation}
        state={{ kind: 'ready', rows: [] }}
        records={<PersonalAttendancePanel />}
      />
    );
  if (!operationId || !learnerId)
    return (
      <BrentwoodLearnerRecordsPage
        frameId="main-content"
        view="transcripts"
        subtitle={subtitle}
        navigation={navigation}
        state={{
          kind: 'restricted',
          message:
            'Select an authorized operation and account context to view records.',
        }}
      />
    );
  return (
    <TranscriptRecords
      operationId={operationId}
      learnerId={learnerId}
      subtitle={subtitle}
    />
  );
}
