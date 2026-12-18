import { useAcademicTranscripts } from '../lib/academic-record-queries.js';
import { useEnrollmentPlacements } from '../lib/enrollment-queries.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PersonRecordLinks } from '../components/person-record-links.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import {
  deploymentRecordLink,
  matchingLearner,
} from '../lib/person-record-links.js';
import {
  AcademicTranscriptRecord,
  type AcademicTranscript,
} from '../components/academic-transcript-record.js';
import { ReportCardAdministration } from '../components/report-card-administration.js';
import { RegistrarAdmissionQueue } from '../components/registrar-admission-queue.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { personField } from '../components/record-selectors.js';
import { TranscriptIssuanceForm } from '../components/transcript-issuance-form.js';
import { unwrap } from '../lib/api.js';
import { returnedSupersededTranscripts } from '../lib/learner-records.js';
import { usePersonNames } from '../lib/person-names.js';
import { personLabel } from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

type EnrollmentPlacement = {
  enrollmentId: string;
  deploymentId: string;
  classEnrollmentId: string;
  classId: string;
  state: string;
  creditMode: string;
};

type AcademicStudent =
  paths['/api/v1/academic-students']['get']['responses'][200]['content']['application/json']['items'][number];

export function RegistrarPage() {
  const directoryOrganization = useDirectoryOrganization();
  const personNames = usePersonNames(directoryOrganization);
  const { client, headers, scopeKey, operationId, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId || '';
  const [searchParams] = useSearchParams();
  const learnerId = searchParams.get('learnerId');
  const placements = useEnrollmentPlacements();
  const students = useSdkQuery(
    `${scopeKey}:registrar:academic-students`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return iterateCollection<AcademicStudent>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/academic-students', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 99,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      );
    },
  );
  const transcripts = useAcademicTranscripts(operationId, 99);

  const placementColumns = useMemo<DirectoryColumn<EnrollmentPlacement>[]>(
    () => [
      {
        id: 'class',
        title: 'Class placement',
        render: (item) => (
          <Link to={recordPath({ kind: 'class', classId: item.classId })}>
            {item.classId}
          </Link>
        ),
      },
      {
        id: 'deployment',
        title: 'Deployment',
        render: (item) => (
          <Link to={deploymentRecordLink(item.deploymentId).href}>
            {item.deploymentId}
          </Link>
        ),
      },
      {
        id: 'enrollment',
        title: 'Enrollment',
        render: (item) => item.enrollmentId,
      },
      { id: 'state', title: 'State', render: (item) => item.state },
      { id: 'mode', title: 'Mode', render: (item) => item.creditMode },
    ],
    [],
  );
  const studentColumns = useMemo<DirectoryColumn<AcademicStudent>[]>(
    () => [
      {
        id: 'student-number',
        title: 'Student number',
        render: (item) => item.studentNumber,
      },
      {
        id: 'person',
        title: 'Person',
        render: (item) => (
          <div className="page-stack">
            <span>{personLabel(personNames, item.personId)}</span>
            <PersonRecordLinks
              personId={item.personId}
              organizationId={directoryOrganization}
              label={`Records for student ${item.studentNumber}`}
            />
          </div>
        ),
      },
      { id: 'status', title: 'Status', render: (item) => item.status },
    ],
    [directoryOrganization, personNames],
  );
  const superseded = useMemo(
    () => returnedSupersededTranscripts(transcripts.data?.items ?? []),
    [transcripts.data],
  );
  const transcriptColumns = useMemo<DirectoryColumn<AcademicTranscript>[]>(
    () => [
      {
        id: 'issued',
        title: 'Issued',
        render: (item) =>
          item.issuedAt ? formatDateTime(item.issuedAt) : 'Pending',
      },
      {
        id: 'student',
        title: 'Academic student',
        render: (item) => item.snapshot.student_number,
      },
      {
        id: 'revision',
        title: 'Supersedes',
        render: (item) => item.supersedesId || 'Initial issuance',
      },
      {
        id: 'snapshot',
        title: 'Snapshot',
        render: (item) => (
          <details>
            <summary>View server-issued snapshot</summary>
            <AcademicTranscriptRecord
              transcript={item}
              superseded={superseded.has(item.id)}
            />
          </details>
        ),
      },
    ],
    [superseded],
  );

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Registrar"
        title="Student information system"
        subtitle="Academic records, class participation, attendance and transcripts."
        actions={
          <div className="inline-actions">
            <Button asChild variant="secondary">
              <Link
                to={
                  learnerId
                    ? `/attendance?learnerId=${encodeURIComponent(learnerId)}`
                    : '/attendance'
                }
              >
                Attendance
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to="/student-services">Restricted services</Link>
            </Button>
          </div>
        }
      />
      {!operationId ? (
        <Notice tone="attention">
          Select an operation workspace before using registrar records or
          commands.
        </Notice>
      ) : null}
      <Notice tone="info">
        Credit and noncredit participation share the same class lifecycle. An
        academic student record and placement are not substitutes for program
        enrollment, and the browser never calculates official credit or
        graduation eligibility.
      </Notice>
      {learnerId ? (
        <Notice tone="info">
          Showing loaded academic students and issued transcripts for this
          learner. <Link to="/registrar">Show every loaded record</Link>
        </Notice>
      ) : null}
      <div className="operations-grid">
        <Panel
          title="Enrollment placements"
          description="Personal and guardian-authorized placements. This is not an operation-wide registrar roster."
        >
          <DirectoryTable
            label="Enrollment placements"
            caption="Self and guardian placement history returned by the canonical enrollment API."
            rows={placements.data?.items || []}
            columns={placementColumns}
            rowKey={(item) => item.classEnrollmentId}
            loading={placements.loading ? 'Loading placements.' : false}
            {...(placements.error instanceof Error
              ? { error: placements.error.message }
              : {})}
            onRetry={() => void placements.refetch()}
            empty={
              <EmptyState
                title="No placement records"
                description="Interest, applications, offers, and reservations are not enrollment placements."
              />
            }
          />
          {placements.data && !placements.data.complete ? (
            <Notice tone="attention">
              More placements exist beyond the bounded collection. The displayed
              records are not the entire history.
            </Notice>
          ) : null}
        </Panel>
        <Panel
          title="Academic students"
          description="Formal school records scoped to the selected operation."
        >
          <DirectoryTable
            label="Academic students"
            caption="Authorized academic student records; credit status is established elsewhere."
            rows={(students.data?.items ?? []).filter(
              (item) => !learnerId || item.personId === learnerId,
            )}
            columns={studentColumns}
            rowKey={(item) => item.id}
            loading={students.loading ? 'Loading academic students.' : false}
            {...(students.error instanceof Error
              ? { error: students.error.message }
              : {})}
            onRetry={() => void students.refetch()}
            empty={<EmptyState title="No academic students" kind="records" />}
          />
        </Panel>
      </div>
      <RegistrarAdmissionQueue />
      <ReportCardAdministration
        key={scopeKey}
        operationId={operationId}
        classes={[
          ...new Set((placements.data?.items ?? []).map((row) => row.classId)),
        ].map((id) => ({ id, title: id }))}
      />
      <Panel
        title="Issued transcripts"
        description="Read-only snapshots returned by the API. Locally rendered content is not an issued credential or downloadable legal record."
      >
        <DirectoryTable
          label="Academic transcripts"
          caption="Immutable server-issued transcript snapshots and revision lineage."
          rows={matchingLearner(transcripts.data?.items ?? [], learnerId)}
          columns={transcriptColumns}
          rowKey={(item) => item.id}
          loading={transcripts.loading ? 'Loading issued transcripts.' : false}
          {...(transcripts.error instanceof Error
            ? { error: transcripts.error.message }
            : {})}
          onRetry={() => void transcripts.refetch()}
          empty={<EmptyState title="No issued transcripts" kind="records" />}
        />
      </Panel>
      <Panel
        title="Issue academic transcript"
        description="Choose an authorized academic student and, for a correction, an existing issuance. The server determines whether coursework and issuer authority permit issuance."
      >
        {students.data?.complete === false ||
        transcripts.data?.complete === false ? (
          <Notice tone="attention">
            The returned academic records exceed the current search bound.
            Issuance selection is unavailable until a complete scoped search is
            supported.
          </Notice>
        ) : (students.loading && !students.data) ||
          (transcripts.loading && !transcripts.data) ? (
          <Notice tone="info">Loading authorized academic records.</Notice>
        ) : students.error || transcripts.error ? (
          <Notice tone="danger">
            Academic records could not be loaded. Retry the tables above before
            issuing a transcript.
          </Notice>
        ) : operationId && students.data && transcripts.data ? (
          <TranscriptIssuanceForm
            key={scopeKey}
            students={students.data.items}
            transcripts={transcripts.data.items}
            refreshing={students.loading || transcripts.loading}
            onIssue={async (values) =>
              unwrap(
                await client.POST('/api/v1/academic-transcripts', {
                  headers,
                  body: { operationId, ...values },
                }),
              )
            }
            refresh={[transcripts.refetch]}
          />
        ) : null}
      </Panel>
      <div className="operations-grid">
        <Panel title="Create academic year">
          <OperationForm
            compact
            fields={[
              { name: 'name', label: 'Year name', required: true },
              {
                name: 'startsOn',
                label: 'Starts on (YYYY-MM-DD)',
                required: true,
              },
              { name: 'endsOn', label: 'Ends on (YYYY-MM-DD)', required: true },
            ]}
            submitLabel="Create year"
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/academic-years', {
                  headers,
                  body: {
                    operationId,
                    name: formText(values['name']).trim(),
                    startsOn: formText(values['startsOn']).trim(),
                    endsOn: formText(values['endsOn']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
          />
        </Panel>
        <Panel title="Create academic term">
          <OperationForm
            compact
            fields={[
              {
                name: 'academicYearId',
                label: 'Academic year ID',
                required: true,
              },
              { name: 'name', label: 'Term name', required: true },
              {
                name: 'startsOn',
                label: 'Starts on (YYYY-MM-DD)',
                required: true,
              },
              { name: 'endsOn', label: 'Ends on (YYYY-MM-DD)', required: true },
            ]}
            submitLabel="Create term"
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/academic-terms', {
                  headers,
                  body: {
                    academicYearId: formText(values['academicYearId']).trim(),
                    name: formText(values['name']).trim(),
                    startsOn: formText(values['startsOn']).trim(),
                    endsOn: formText(values['endsOn']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
          />
        </Panel>
        <Panel title="Create academic student">
          <OperationForm
            compact
            fields={[
              personField(
                { name: 'personId', label: 'Person', required: true },
                organizationId,
              ),
              {
                name: 'studentNumber',
                label: 'Student number',
                required: true,
              },
            ]}
            submitLabel="Create record"
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/academic-students', {
                  headers,
                  body: {
                    operationId,
                    personId: formText(values['personId']).trim(),
                    studentNumber: formText(values['studentNumber']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
            refresh={[students.refetch]}
          />
        </Panel>
        <Panel title="Place academic student">
          <OperationForm
            compact
            fields={[
              {
                name: 'studentRecordId',
                label: 'Academic student ID',
                required: true,
              },
              { name: 'enrollmentId', label: 'Enrollment ID', required: true },
              {
                name: 'academicYearId',
                label: 'Academic year ID',
                required: true,
              },
              { name: 'gradeLevel', label: 'Grade level', required: true },
              {
                name: 'validFrom',
                label: 'Valid from (ISO time)',
                required: true,
              },
              { name: 'validTo', label: 'Valid to (ISO time)' },
            ]}
            submitLabel="Record placement"
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/academic-placements', {
                  headers,
                  body: {
                    studentRecordId: formText(values['studentRecordId']).trim(),
                    enrollmentId: formText(values['enrollmentId']).trim(),
                    academicYearId: formText(values['academicYearId']).trim(),
                    gradeLevel: formText(values['gradeLevel']).trim(),
                    validFrom: formText(values['validFrom']).trim(),
                    ...(formText(values['validTo']).trim()
                      ? { validTo: formText(values['validTo']).trim() }
                      : {}),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
          />
        </Panel>
        <Panel
          title="Adopt official grade"
          description="Uses a released outcome; it does not average assignments or promote a draft grade."
        >
          <OperationForm
            compact
            fields={[
              {
                name: 'studentRecordId',
                label: 'Academic student ID',
                required: true,
              },
              {
                name: 'outcomeId',
                label: 'Released outcome ID',
                required: true,
              },
              { name: 'termId', label: 'Academic term ID' },
              { name: 'priorGradeId', label: 'Prior official grade ID' },
            ]}
            submitLabel="Adopt grade"
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/official-academic-grades', {
                  headers,
                  body: {
                    studentRecordId: formText(values['studentRecordId']).trim(),
                    outcomeId: formText(values['outcomeId']).trim(),
                    ...(formText(values['termId']).trim()
                      ? { termId: formText(values['termId']).trim() }
                      : {}),
                    ...(formText(values['priorGradeId']).trim()
                      ? {
                          priorGradeId: formText(values['priorGradeId']).trim(),
                        }
                      : {}),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
          />
        </Panel>
        <Panel title="Award academic credit">
          <OperationForm
            compact
            fields={[
              {
                name: 'officialGradeId',
                label: 'Official grade ID',
                required: true,
              },
              { name: 'credits', label: 'Credits', required: true },
              { name: 'subject', label: 'Subject', required: true },
            ]}
            submitLabel="Award credit"
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/academic-credit-awards', {
                  headers,
                  body: {
                    officialGradeId: formText(values['officialGradeId']).trim(),
                    credits: formText(values['credits']).trim(),
                    subject: formText(values['subject']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
          />
        </Panel>
        <Panel title="Check graduation eligibility">
          <OperationForm
            compact
            fields={[
              {
                name: 'studentRecordId',
                label: 'Academic student ID',
                required: true,
              },
              {
                name: 'requirementId',
                label: 'Requirement ID',
                required: true,
              },
            ]}
            submitLabel="Check server eligibility"
            successLabel="Eligibility read complete."
            renderResult={(result) => {
              const eligibility = result as {
                eligible: boolean;
                requiredCount: number;
                fulfilledCount: number;
              };
              return (
                <p>
                  Server decision:{' '}
                  <strong>
                    {eligibility.eligible ? 'Eligible' : 'Not eligible'}
                  </strong>
                  . {eligibility.fulfilledCount} of {eligibility.requiredCount}{' '}
                  requirements fulfilled.
                </p>
              );
            }}
            onSubmit={async (values) =>
              unwrap(
                await client.GET('/api/v1/graduation-eligibility', {
                  headers,
                  params: {
                    query: {
                      studentRecordId: formText(
                        values['studentRecordId'],
                      ).trim(),
                      requirementId: formText(values['requirementId']).trim(),
                    },
                  },
                }),
              )
            }
          />
        </Panel>
        <Panel title="Record graduation decision">
          <OperationForm
            compact
            fields={[
              {
                name: 'studentRecordId',
                label: 'Academic student ID',
                required: true,
              },
              {
                name: 'requirementId',
                label: 'Requirement ID',
                required: true,
              },
              {
                name: 'decision',
                label: 'Decision',
                required: true,
                type: 'select',
                options: [
                  { value: 'approved', label: 'Approved' },
                  { value: 'denied', label: 'Denied' },
                  { value: 'deferred', label: 'Deferred' },
                ],
              },
              { name: 'priorDecisionId', label: 'Prior decision ID' },
            ]}
            submitLabel="Record decision"
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/graduation-decisions', {
                  headers,
                  body: {
                    studentRecordId: formText(values['studentRecordId']).trim(),
                    requirementId: formText(values['requirementId']).trim(),
                    decision: formText(values['decision']) as
                      'approved' | 'denied' | 'deferred',
                    ...(formText(values['priorDecisionId']).trim()
                      ? {
                          priorDecisionId: formText(
                            values['priorDecisionId'],
                          ).trim(),
                        }
                      : {}),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              )
            }
          />
        </Panel>
      </div>
    </PageFrame>
  );
}
