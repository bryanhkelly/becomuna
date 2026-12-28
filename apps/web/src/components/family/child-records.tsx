import {
  Button,
  DashboardPanel,
  DirectoryTable,
  DisclosureSection,
  Drawer,
  EmptyState,
  Notice,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useAcademicTranscripts } from '../../lib/academic-record-queries.js';
import { unwrap } from '../../lib/api.js';
import { useCredentialDownload } from '../../lib/credential-download.js';
import { type ChildSection } from '../../lib/family.js';
import {
  recordedDate,
  reportCardPeriods,
} from '../../lib/learner-record-presentation.js';
import {
  useLearnerCredentials,
  useReportCardGrades,
} from '../../lib/learner-record-queries.js';
import {
  representedRecords,
  returnedSupersededTranscripts,
} from '../../lib/learner-records.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { LearnerGraduation } from '../graduation.js';
import { AcademicTranscriptRecord } from '../academic-transcript-record.js';
import { CollectionState } from '../collection-state.js';
import { RecordCorrectionRequests } from '../learner-requests.js';
import { CredentialReleaseList } from '../credential-release-list.js';
import { OperationForm, formText } from '../operation-form.js';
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
  const transcripts = useAcademicTranscripts(operationId, 50);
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
  const credentials = useLearnerCredentials(issuerId, operationId);
  const { download, downloadingId, downloadError } = useCredentialDownload(
    issuerId,
    operationId,
    credentials.refetch,
  );
  const items = (credentials.data?.items ?? []).filter(
    (item) => item.kind !== null && item.personId === learnerId,
  );
  return (
    <CollectionState
      query={credentials}
      itemCount={items.length}
      loadingLabel="Loading certificates and badges."
      emptyLabel="No certificates or badges yet"
      incompleteLabel="Additional certificates or badges may exist."
    >
      <Stack>
        {downloadError ? <Notice tone="danger">{downloadError}</Notice> : null}
        <RecordList label="Certificates and badges" presentation="plain">
          {items.map((item) => (
            <RecordRow
              key={item.id}
              title={item.title ?? 'Credential record'}
              context={item.issuerName ?? 'Issuer name unavailable'}
              detail={[
                item.classTitle,
                `Issued ${recordedDate(item.issuedAt)}`,
                item.expiresAt
                  ? `Expires ${recordedDate(item.expiresAt)}`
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
                item.status === 'current' ? (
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
                ) : undefined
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
          <p key={item.id}>
            To {item.destinationName} ({item.state})
          </p>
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

/**
 * A child's records in one place. Attendance, released copies and transfers
 * are read as the guardian. Report cards, transcripts and awards are issued to
 * the child, so the API returns them only while the account acts for the child.
 */
export function ChildRecords({
  learnerId,
  childName,
  acting,
  actAs,
  mayReadAttendance,
  mayRequest,
  section,
  onSection,
}: {
  learnerId: string;
  childName: string;
  /** The account is acting for this child now, rather than for itself. */
  acting: boolean;
  /** Starts acting for the child, where the account has been allowed to. */
  actAs?: { pending: boolean; start: () => void } | undefined;
  mayReadAttendance: boolean;
  mayRequest: boolean;
  section: ChildSection;
  onSection: (section: ChildSection) => void;
}) {
  const { session, operationId } = useScopedSdk();
  const issuerId = session?.workspace.organizationId;
  const disclosure = (id: ChildSection) => ({
    id,
    headingLevel: 'h3' as const,
    open: section === id,
    onOpenChange: (next: boolean) => onSection(next ? id : 'overview'),
  });
  const issued = acting && operationId && issuerId;
  const notActing = (
    <EmptyState
      title="Not open in your own account"
      description={
        actAs
          ? `The school keeps these in ${childName}'s own record. Open them on ${childName}'s behalf.`
          : 'The school has not opened these to your account. A copy it releases to you appears under Released to you.'
      }
      {...(actAs
        ? {
            actions: (
              <Button
                type="button"
                loading={actAs.pending}
                onClick={actAs.start}
              >
                Open on {childName}&apos;s behalf
              </Button>
            ),
          }
        : {})}
    />
  );
  return (
    <DashboardPanel title="Records">
      <Stack>
        <DisclosureSection
          title="Attendance"
          description="Days recorded, absence notices and excuses."
          {...disclosure('attendance')}
        >
          {section !== 'attendance' ? null : mayReadAttendance || acting ? (
            <LearnerAttendance learnerId={learnerId} canSubmit={!acting} />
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
          {section !== 'report-cards' ? null : issued ? (
            <ReportCards operationId={operationId} learnerId={learnerId} />
          ) : (
            notActing
          )}
        </DisclosureSection>
        <DisclosureSection
          title="Transcripts"
          description="Transcripts the school has issued."
          {...disclosure('transcripts')}
        >
          {section !== 'transcripts' ? null : issued ? (
            <Transcripts operationId={operationId} learnerId={learnerId} />
          ) : (
            notActing
          )}
        </DisclosureSection>
        <DisclosureSection
          title="Graduation"
          description="Progress toward graduating, and any diploma."
          {...disclosure('graduation')}
        >
          {section !== 'graduation' ? null : issued ? (
            <LearnerGraduation
              operationId={operationId}
              learnerId={learnerId}
            />
          ) : (
            notActing
          )}
        </DisclosureSection>
        <DisclosureSection
          title="Certificates and badges"
          description="Awards earned, with a copy to download."
          {...disclosure('credentials')}
        >
          {section !== 'credentials' ? null : issued ? (
            <Credentials
              issuerId={issuerId}
              operationId={operationId}
              learnerId={learnerId}
            />
          ) : (
            notActing
          )}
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
      </Stack>
    </DashboardPanel>
  );
}
