import {
  DisclosureSection,
  Notice,
  PageSection,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useAcademicTranscripts } from '../lib/academic-record-queries.js';
import { formatDate } from '../lib/format.js';
import {
  useLearnerCredentials,
  useReportCardGrades,
} from '../lib/learner-record-queries.js';
import { representedRecords } from '../lib/learner-records.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSession } from '../lib/session.js';
import { LearnerGraduation, TranscriptFiles } from './graduation.js';
import { RecordCorrectionRequests } from './learner-requests.js';
import { CredentialReleaseList } from './credential-release-list.js';
import { RecordSharing } from './record-sharing.js';

/** What a bounded read confirms: a count, a lower bound, or neither. */
function countLabel(
  query: {
    loading: boolean;
    error: unknown;
    data: { complete: boolean } | undefined;
  },
  count: number,
  latest?: string | null,
) {
  if (query.error != null) return 'Open to try reading these again';
  if (!query.data) return query.loading ? 'Checking…' : 'Not available';
  if (!count)
    return query.data.complete ? 'None yet' : 'Open to see the full list';
  const total = query.data.complete ? `${count}` : `At least ${count}`;
  return latest ? `${total}, latest ${formatDate(latest)}` : total;
}

const latestOf = (dates: readonly (string | null)[]) =>
  dates.reduce<string | null>(
    (latest, date) => (date && (!latest || date > latest) ? date : latest),
    null,
  );

function IssuedRecords({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const transcripts = useAcademicTranscripts(operationId, 50);
  const grades = useReportCardGrades(operationId, learnerId);
  const credentials = useLearnerCredentials();
  const issued = representedRecords(
    transcripts.data?.items ?? [],
    learnerId,
  ).filter((item) => item.issuedAt);
  const finalized = (grades.data?.items ?? []).filter(
    (item) => item.learnerId === learnerId,
  );
  const awards = (credentials.data?.items ?? []).filter(
    (item) => item.kind !== null,
  );
  return (
    <>
      <RecordRow
        title="Transcripts"
        detail={countLabel(
          transcripts,
          issued.length,
          latestOf(issued.map((item) => item.issuedAt)),
        )}
        href="/learning/records"
      />
      <RecordRow
        title="Report card grades"
        detail={countLabel(
          grades,
          finalized.length,
          latestOf(finalized.map((item) => item.finalizedAt)),
        )}
        href="/learning/report-cards"
      />
      <RecordRow
        title="Certificates and badges"
        detail={countLabel(
          credentials,
          awards.length,
          latestOf(awards.map((item) => item.issuedAt)),
        )}
        href="/learning/credentials"
      />
    </>
  );
}

/** The learner's records in one place, each opening its full page. */
export function LearnerRecordsSection() {
  const { session, operationId } = useSession();
  const learnerId = session?.context.representedPersonId;
  const [correcting, setCorrecting] = useState(false);
  const [graduation, setGraduation] = useState(false);
  const [sharing, setSharing] = useState(false);
  return (
    <Stack gap="relaxed">
      <PageSection
        title="Records"
        description="Your results, attendance and the records your school has issued."
        headingLevel="h3"
      >
        <RecordList label="Records" presentation="plain">
          <RecordRow
            title="Released grades"
            detail="Results your teachers have released, by class"
            href="/learning/grades"
          />
          <RecordRow
            title="Attendance"
            detail="Your official daily attendance and excuse requests"
            href="/learning/attendance"
          />
          {operationId && learnerId ? (
            <IssuedRecords operationId={operationId} learnerId={learnerId} />
          ) : null}
        </RecordList>
        {operationId && learnerId ? (
          <DisclosureSection
            title="Graduation and files"
            description="Your progress toward graduating, and transcripts and diplomas to download."
            headingLevel="h4"
            open={graduation}
            onOpenChange={setGraduation}
          >
            {graduation ? (
              <Stack>
                <TranscriptFiles
                  operationId={operationId}
                  learnerId={learnerId}
                />
                <LearnerGraduation
                  operationId={operationId}
                  learnerId={learnerId}
                />
              </Stack>
            ) : null}
          </DisclosureSection>
        ) : null}
        {learnerId ? (
          <DisclosureSection
            title="Corrections"
            description="Tell a school when something it holds about you is wrong."
            headingLevel="h4"
            open={correcting}
            onOpenChange={setCorrecting}
          >
            {correcting ? (
              <RecordCorrectionRequests learnerId={learnerId} />
            ) : null}
          </DisclosureSection>
        ) : null}
        {learnerId && isPersonalContext(session) ? (
          <DisclosureSection
            title="Sharing with teachers"
            description="Let a teacher of one of your classes see your learner record for a set time."
            headingLevel="h4"
            open={sharing}
            onOpenChange={setSharing}
          >
            {sharing ? <RecordSharing learnerId={learnerId} /> : null}
          </DisclosureSection>
        ) : null}
        {operationId ? null : (
          <Notice tone="info">
            Select a program workspace to see transcripts, report cards and
            certificates here.
          </Notice>
        )}
      </PageSection>
      <PageSection
        title="Records released to you"
        description="Copies your school has released for you to open."
        headingLevel="h3"
      >
        <CredentialReleaseList />
      </PageSection>
    </Stack>
  );
}
