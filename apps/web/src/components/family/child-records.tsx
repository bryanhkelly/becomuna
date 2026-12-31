import { transferStatus } from '../../lib/request-status.js';
import { RequestSummary } from '../request-summary.js';
import {
  Button,
  DashboardPanel,
  DirectoryTable,
  DisclosureSection,
  Drawer,
  Notice,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { useAcademicTranscripts } from '../../lib/academic-record-queries.js';
import { unwrap } from '../../lib/api.js';
import {
  awardDate,
  credentialUrl,
  useCredentialNameChoice,
} from '../../lib/credential-sharing.js';
import { ShareLinkActions } from '../share-actions.js';
import { useCredentialDownload } from '../../lib/credential-download.js';
import { type ChildSection } from '../../lib/family.js';
import { reportCardPeriods } from '../../lib/learner-record-presentation.js';
import {
  useChildRecordPrograms,
  useLearnerCredentials,
  useReportCardGrades,
} from '../../lib/learner-record-queries.js';
import {
  representedRecords,
  returnedSupersededTranscripts,
} from '../../lib/learner-records.js';
import { useSdkQuery } from '../../lib/query.js';
import { useUrlText } from '../../lib/url-state.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { LearnerGraduation } from '../graduation.js';
import { AcademicTranscriptRecord } from '../academic-transcript-record.js';
import { CollectionState } from '../collection-state.js';
import { RecordCorrectionRequests } from '../learner-requests.js';
import { CredentialReleaseList } from '../credential-release-list.js';
import { RecordSharing } from '../record-sharing.js';
import { OperationForm, formText } from '../operation-form.js';
import { ChildAttendanceLetters } from './child-attendance-letters.js';
import { LearnerAttendance } from '../personal-attendance-panel.js';
import {
  RecordList as LoadedRecords,
  dateField,
} from '../school-operations.js';

function ReportCards({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const grades = useReportCardGrades(operationId, learnerId);
  const items = (grades.data?.items ?? []).filter(
    (item) => item.learnerId === learnerId,
  );
  return (
    <CollectionState
      query={grades}
      itemCount={items.length}
      loadingLabel="Loading finalized report card grades."
      emptyLabel="No finalized grades yet"
      emptyDescription="Grades appear here once the school finalizes them."
      incompleteLabel="Additional finalized grades may exist."
    >
      <Stack>
        {reportCardPeriods(items).map((period) => (
          <DirectoryTable
            key={period.id}
            label={period.title}
            caption={period.issuerName}
            rows={period.grades}
            rowKey={(row) => row.id}
            columns={[
              { id: 'class', title: 'Class', render: (row) => row.classTitle },
              {
                id: 'checkpoint',
                title: 'Grade checkpoint',
                render: (row) => row.checkpointTitle,
              },
              { id: 'grade', title: 'Grade', render: (row) => row.grade },
              {
                id: 'finalized',
                title: 'Finalized',
                render: (row) =>
                  row.corrected ? `${row.finalized}, corrected` : row.finalized,
              },
            ]}
          />
        ))}
      </Stack>
    </CollectionState>
  );
}

function Transcripts({
  operationId,
  learnerId,
}: {
  operationId: string;
  learnerId: string;
}) {
  const transcripts = useAcademicTranscripts(operationId, 50, learnerId);
  const items = representedRecords(transcripts.data?.items ?? [], learnerId)
    .filter((item) => item.issuedAt)
    .sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? ''));
  const superseded = returnedSupersededTranscripts(items);
  return (
    <CollectionState
      query={transcripts}
      itemCount={items.length}
      loadingLabel="Loading transcripts."
      emptyLabel="No transcripts issued yet"
      incompleteLabel="Additional issued records may exist."
    >
      <Stack gap="relaxed">
        {items.map((item) => (
          <AcademicTranscriptRecord
            key={item.id}
            transcript={item}
            superseded={superseded.has(item.id)}
          />
        ))}
      </Stack>
    </CollectionState>
  );
}

function Credentials({
  issuerId,
  operationId,
  learnerId,
}: {
  issuerId: string;
  operationId: string;
  learnerId: string;
}) {
  const credentials = useLearnerCredentials({
    issuerId,
    operationId,
    learnerId,
  });
  const { download, downloadingId, downloadError } = useCredentialDownload(
    credentials.refetch,
    { operationId, learnerId },
  );
  const { choice, choose } = useCredentialNameChoice(credentials.refetch);
  const all = (credentials.data?.items ?? []).filter(
    (item) => item.kind !== null && item.personId === learnerId,
  );
  // A link can name one; without it, or when it is not here, all are shown.
  const [named, setNamed] = useUrlText('credential');
  const only = all.filter((item) => item.id === named);
  const items = only.length ? only : all;
  return (
    <CollectionState
      query={credentials}
      itemCount={items.length}
      loadingLabel="Loading certificates and badges."
      emptyLabel="No certificates or badges yet"
      incompleteLabel="Additional certificates or badges may exist."
    >
      <Stack>
        {items.length < all.length ? (
          <span>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setNamed('')}
            >
              All certificates and badges
            </Button>
          </span>
        ) : null}
        {downloadError ? <Notice tone="danger">{downloadError}</Notice> : null}
        {choice.kind === 'accepted' || choice.kind === 'failed' ? (
          <Notice tone={choice.kind === 'failed' ? 'danger' : 'success'}>
            {choice.detail}
          </Notice>
        ) : null}
        <RecordList label="Certificates and badges" presentation="plain">
          {items.map((item) => (
            <RecordRow
              key={item.id}
              title={item.title ?? 'Credential record'}
              context={item.issuerName ?? 'Issuer name unavailable'}
              detail={[
                item.classTitle,
                item.skills.length ? item.skills.join(', ') : null,
                `Issued ${awardDate(item.issuedAt, item.timeZone)}`,
                item.expiresAt
                  ? `Expires ${awardDate(item.expiresAt, item.timeZone)}`
                  : null,
                item.verificationCode
                  ? item.showsName
                    ? 'Public page shows the name'
                    : 'Public page does not show the name'
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              status={
                <StatusBadge
                  tone={item.status === 'current' ? 'success' : 'neutral'}
                >
                  {item.status.replaceAll('_', ' ')}
                </StatusBadge>
              }
              actions={
                <>
                  {item.status === 'current' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Download ${item.title ?? 'credential'}`}
                      loading={downloadingId === item.id}
                      disabled={Boolean(downloadingId)}
                      onClick={() => void download(item)}
                    >
                      Download
                    </Button>
                  ) : null}
                  {item.verificationCode ? (
                    <ShareLinkActions
                      url={credentialUrl(item.verificationCode)}
                      title={item.title ?? 'Credential record'}
                      copyLabel="Copy public link"
                    />
                  ) : null}
                  {item.mayChooseName ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`${item.showsName ? 'Hide' : 'Show'} name on the public page for ${item.title ?? 'this credential'}`}
                      loading={
                        choice.kind === 'pending' && choice.id === item.id
                      }
                      disabled={choice.kind === 'pending'}
                      onClick={() => void choose(item.id, !item.showsName)}
                    >
                      {item.showsName ? 'Hide name' : 'Show name'}
                    </Button>
                  ) : null}
                </>
              }
            />
          ))}
        </RecordList>
      </Stack>
    </CollectionState>
  );
}

function RecordsTransfers({
  learnerId,
  childName,
  mayRequest,
}: {
  learnerId: string;
  childName: string;
  mayRequest: boolean;
}) {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const [open, setOpen] = useState(false);
  const transfers = useSdkQuery(
    `${scopeKey}:my-records-transfers`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/records-transfer-requests', {
          headers,
          signal,
        }),
      ),
  );
  return (
    <Stack>
      <LoadedRecords
        query={transfers}
        items={transfers.data?.items.filter(
          (item) => item.learnerId === learnerId,
        )}
        empty="No records-transfer requests."
      >
        {(item) => (
          <Stack key={item.id} gap="compact">
            <p>To {item.destinationName}</p>
            <RequestSummary
              status={transferStatus(item.state)}
              askedAt={item.createdAt}
              next={transferStatus(item.state).next}
            />
          </Stack>
        )}
      </LoadedRecords>
      {mayRequest ? (
        <span>
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>
            Transfer records
          </Button>
        </span>
      ) : (
        <p>
          Your relationship with {childName} does not cover records transfers.
          Ask the school to add it.
        </p>
      )}
      <Drawer
        title="Transfer records"
        description={`Ask the school to send ${childName}'s records to another school.`}
        open={open}
        onClose={() => setOpen(false)}
      >
        <OperationForm
          compact
          fields={[
            {
              name: 'destinationName',
              label: 'Receiving school',
              required: true,
            },
            { name: 'destinationEmail', label: 'Receiving school email' },
            dateField('lastDay', 'Last day'),
          ]}
          submitLabel="Request records transfer"
          successLabel="Records transfer requested."
          refresh={[transfers.refetch]}
          onSubmit={async (values) =>
            unwrap(
              await client.POST('/api/v1/records-transfer-requests', {
                headers,
                body: {
                  ...(operationId ? { operationId } : {}),
                  learnerId,
                  destinationName: formText(values['destinationName']).trim(),
                  destinationEmail:
                    formText(values['destinationEmail']).trim() || null,
                  lastDay: formText(values['lastDay']).trim() || null,
                  idempotencyKey: String(values.idempotencyKey),
                },
              }),
            )
          }
        />
      </Drawer>
    </Stack>
  );
}

/** One kind of record, for each program that lets this guardian read it. */
function ChildProgramRecords({
  learnerId,
  childName,
  kind,
  children,
}: {
  learnerId: string;
  childName: string;
  kind: 'academicRecords' | 'credentials';
  children: (program: { operationId: string; issuerId: string }) => ReactNode;
}) {
  const programs = useChildRecordPrograms(learnerId);
  const items = (programs.data?.items ?? []).filter((item) => item[kind]);
  return (
    <CollectionState
      query={{
        ...programs,
        data: programs.data && { ...programs.data, complete: true },
      }}
      itemCount={items.length}
      loadingLabel="Loading records."
      incompleteLabel="More programs may hold records."
      emptyLabel="Not open to you yet"
      emptyDescription={`No school has opened these to you for ${childName}. Ask the school to add them to your relationship. A copy it releases to you appears under Released to you.`}
    >
      <Stack gap="relaxed">
        {items.map((item) => (
          <Stack key={item.operationId}>
            {items.length > 1 ? (
              <p>
                {item.operationName}, {item.issuerName}
              </p>
            ) : null}
            {children(item)}
          </Stack>
        ))}
      </Stack>
    </CollectionState>
  );
}

/**
 * A child's records in one place, read as the guardian. The school says what
 * its relationship with the guardian covers, and the API holds to it.
 */
export function ChildRecords({
  learnerId,
  childName,
  acting,
  mayReadAttendance,
  mayShare,
  mayRequest,
  section,
  onSection,
}: {
  learnerId: string;
  childName: string;
  /** The account is acting for this child now, rather than for itself. */
  acting: boolean;
  mayReadAttendance: boolean;
  mayShare: boolean;
  mayRequest: boolean;
  section: ChildSection;
  onSection: (section: ChildSection) => void;
}) {
  const disclosure = (id: ChildSection) => ({
    id,
    headingLevel: 'h3' as const,
    open: section === id,
    onOpenChange: (next: boolean) => onSection(next ? id : 'overview'),
  });
  return (
    <DashboardPanel title="Records">
      <Stack>
        <DisclosureSection
          title="Attendance"
          description="Days recorded, absence notices and excuses."
          {...disclosure('attendance')}
        >
          {section !== 'attendance' ? null : mayReadAttendance || acting ? (
            <Stack>
              {mayReadAttendance ? (
                <ChildAttendanceLetters learnerId={learnerId} />
              ) : null}
              <LearnerAttendance learnerId={learnerId} canSubmit={!acting} />
            </Stack>
          ) : (
            <p>
              Your relationship with {childName} does not cover attendance. Ask
              the school to add it.
            </p>
          )}
        </DisclosureSection>
        <DisclosureSection
          title="Report cards"
          description="Grades finalized for each grading period."
          {...disclosure('report-cards')}
        >
          {section === 'report-cards' ? (
            <ChildProgramRecords
              learnerId={learnerId}
              childName={childName}
              kind="academicRecords"
            >
              {(program) => (
                <ReportCards
                  operationId={program.operationId}
                  learnerId={learnerId}
                />
              )}
            </ChildProgramRecords>
          ) : null}
        </DisclosureSection>
        <DisclosureSection
          title="Transcripts"
          description="Transcripts the school has issued."
          {...disclosure('transcripts')}
        >
          {section === 'transcripts' ? (
            <ChildProgramRecords
              learnerId={learnerId}
              childName={childName}
              kind="academicRecords"
            >
              {(program) => (
                <Transcripts
                  operationId={program.operationId}
                  learnerId={learnerId}
                />
              )}
            </ChildProgramRecords>
          ) : null}
        </DisclosureSection>
        <DisclosureSection
          title="Graduation"
          description="Progress toward graduating, and any diploma."
          {...disclosure('graduation')}
        >
          {section === 'graduation' ? (
            <ChildProgramRecords
              learnerId={learnerId}
              childName={childName}
              kind="academicRecords"
            >
              {(program) => (
                <LearnerGraduation
                  operationId={program.operationId}
                  learnerId={learnerId}
                />
              )}
            </ChildProgramRecords>
          ) : null}
        </DisclosureSection>
        <DisclosureSection
          title="Certificates and badges"
          description="Awards earned, with a copy to download."
          {...disclosure('credentials')}
        >
          {section === 'credentials' ? (
            <ChildProgramRecords
              learnerId={learnerId}
              childName={childName}
              kind="credentials"
            >
              {(program) => (
                <Credentials
                  issuerId={program.issuerId}
                  operationId={program.operationId}
                  learnerId={learnerId}
                />
              )}
            </ChildProgramRecords>
          ) : null}
        </DisclosureSection>
        <DisclosureSection
          title="Released to you"
          description="Copies the school released to you. They may be for any of your children."
          {...disclosure('released')}
        >
          {section === 'released' ? <CredentialReleaseList /> : null}
        </DisclosureSection>
        <DisclosureSection
          title="Records transfers"
          description="Send records to another school and follow the request."
          {...disclosure('transfer')}
        >
          {section === 'transfer' ? (
            <RecordsTransfers
              learnerId={learnerId}
              childName={childName}
              mayRequest={mayRequest && !acting}
            />
          ) : null}
        </DisclosureSection>
        <DisclosureSection
          title="Corrections"
          description="Tell a school when something it holds is wrong."
          {...disclosure('corrections')}
        >
          {section === 'corrections' ? (
            <RecordCorrectionRequests learnerId={learnerId} />
          ) : null}
        </DisclosureSection>
        {acting ? null : (
          <DisclosureSection
            title="Sharing with teachers"
            description={`Let a teacher of one of ${childName}'s classes see the learner record for a set time.`}
            {...disclosure('sharing')}
          >
            {section !== 'sharing' ? null : mayShare ? (
              <RecordSharing learnerId={learnerId} childName={childName} />
            ) : (
              <p>
                Your relationship with {childName} does not cover instruction.
                Ask the school to add it.
              </p>
            )}
          </DisclosureSection>
        )}
      </Stack>
    </DashboardPanel>
  );
}
