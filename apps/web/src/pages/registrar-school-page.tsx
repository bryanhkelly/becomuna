import { Button, Stack } from '@becomuna/brentwood';
import { RegistrarDashboardPage as RegistrarDashboardView } from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { PersonRecordLinks } from '../components/person-record-links.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { useEnrollmentPlacements } from '../lib/enrollment-queries.js';
import { queryView } from '../lib/page-state.js';
import { deploymentRecordLink } from '../lib/person-record-links.js';
import { usePersonNames } from '../lib/person-names.js';
import { personLabel } from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type AcademicStudent =
  paths['/api/v1/academic-students']['get']['responses'][200]['content']['application/json']['items'][number];

type Kind =
  | 'course-changes'
  | 'records-transfer'
  | 'credentials'
  | 'health'
  | 'diplomas'
  | 'inquiries';

const schoolLinks = {
  fieldTripsHref: '/field-trips',
  enrichmentHref: '/enrichment',
  schoolYearHref: '/registrar/school-year',
  courseChangesHref: '/registrar/course-changes',
  recordsTransferHref: '/registrar/records-transfer',
  credentialDeliveryHref: '/registrar/credential-delivery',
  healthReviewHref: '/registrar/health-review',
  diplomaHref: '/registrar/diplomas',
};

export function RegistrarSchoolPage({ kind }: { kind: Kind }) {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const directoryOrganization = useDirectoryOrganization();
  const personNames = usePersonNames(directoryOrganization);
  const placements = useEnrollmentPlacements();
  const students = useSdkQuery(
    `${scopeKey}:registrar-school:academic-students`,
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
  const courses = useSdkQuery(
    `${scopeKey}:course-changes:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/course-change-requests', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      );
    },
  );
  const transfers = useSdkQuery(
    `${scopeKey}:records-transfers:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/records-transfer-requests', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      );
    },
  );
  const releases = useSdkQuery(
    `${scopeKey}:credential-releases:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/credential-releases', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      );
    },
  );
  const health = useSdkQuery(
    `${scopeKey}:health-updates:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/guardian-health-updates', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      );
    },
  );
  const diplomas = useSdkQuery(
    `${scopeKey}:diplomas:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/diplomas', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      );
    },
  );
  const inquiries = useSdkQuery(
    `${scopeKey}:website-inquiries:${operationId ?? 'none'}`,
    async (signal) => {
      if (!operationId) throw new Error('Select an operation workspace first.');
      return unwrap(
        await client.GET('/api/v1/website-inquiries', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      );
    },
  );

  return (
    <RegistrarDashboardView
      frameId="main-content"
      records={{
        links: {
          attendanceHref: '/attendance',
          servicesHref: '/student-services',
        },
        ...(!operationId ? { operationMissing: true } : {}),
        placements: queryView(placements, 'Loading placements.'),
        placementItems: (placements.data?.items ?? []).map((item) => ({
          id: item.classEnrollmentId,
          classPlacement: {
            label: item.classId,
            href: recordPath({ kind: 'class', classId: item.classId }),
          },
          deployment: {
            label: item.deploymentId,
            href: deploymentRecordLink(item.deploymentId).href,
          },
          enrollment: item.enrollmentId,
          state: item.state,
          mode: item.creditMode,
        })),
        placementsIncomplete: !!placements.data && !placements.data.complete,
        onRetryPlacements: () => void placements.refetch(),
        students: queryView(students, 'Loading academic students.'),
        studentItems: (students.data?.items ?? []).map((item) => ({
          id: item.id,
          studentNumber: item.studentNumber,
          person: personLabel(personNames, item.personId),
          records: (
            <PersonRecordLinks
              personId={item.personId}
              organizationId={directoryOrganization}
              label={`Records for student ${item.studentNumber}`}
            />
          ),
          status: item.status,
        })),
        onRetryStudents: () => void students.refetch(),
        transcripts: { kind: 'ready' },
        transcriptItems: [],
        issuance: { availability: 'unavailable' },
        ...schoolLinks,
        schoolOperations: (
          <Stack>
            {kind === 'course-changes'
              ? (courses.data?.items ?? []).map((item) => (
                  <Stack key={item.id}>
                    <p>
                      {item.givenName} {item.familyName}: {item.kind}{' '}
                      {item.classTitle} ({item.state}, guardian{' '}
                      {item.guardianState})
                    </p>
                    {item.state === 'open' &&
                    item.guardianState !== 'pending' &&
                    item.guardianState !== 'declined' ? (
                      <Button
                        onClick={() =>
                          void (async () => {
                            unwrap(
                              await client.POST(
                                '/api/v1/course-change-requests/{requestId}/decision',
                                {
                                  headers,
                                  params: { path: { requestId: item.id } },
                                  body: {
                                    decision: 'approved',
                                    creditMode: 'noncredit',
                                    ...(item.classEnrollmentId
                                      ? {
                                          classEnrollmentId:
                                            item.classEnrollmentId,
                                        }
                                      : {}),
                                    idempotencyKey: crypto.randomUUID(),
                                  },
                                },
                              ),
                            );
                            await courses.refetch();
                          })()
                        }
                      >
                        Approve {item.classTitle}
                      </Button>
                    ) : null}
                  </Stack>
                ))
              : null}
            {kind === 'records-transfer'
              ? (transfers.data?.items ?? []).map((item) => (
                  <Stack key={item.id}>
                    <p>
                      {item.givenName} {item.familyName} to{' '}
                      {item.destinationName} ({item.state})
                    </p>
                    {item.state !== 'completed' ? (
                      <OperationForm
                        compact
                        fields={[
                          {
                            name: 'transcriptId',
                            label: 'Issued transcript',
                            required: true,
                          },
                          {
                            name: 'deliveryMethod',
                            label: 'Delivery method',
                            required: true,
                          },
                          {
                            name: 'receipt',
                            label: 'Receipt reference',
                            required: true,
                          },
                        ]}
                        submitLabel="Record handoff"
                        successLabel="Records handoff recorded."
                        refresh={[transfers.refetch]}
                        onSubmit={async (values) =>
                          unwrap(
                            await client.POST(
                              '/api/v1/records-transfer-requests/{requestId}/handoff',
                              {
                                headers,
                                params: { path: { requestId: item.id } },
                                body: {
                                  transcriptId: formText(
                                    values['transcriptId'],
                                  ).trim(),
                                  deliveryMethod: formText(
                                    values['deliveryMethod'],
                                  ).trim(),
                                  receipt: formText(values['receipt']).trim(),
                                },
                              },
                            ),
                          )
                        }
                      />
                    ) : null}
                  </Stack>
                ))
              : null}
            {kind === 'credentials' ? (
              <>
                <OperationForm
                  fields={[
                    {
                      name: 'issuanceId',
                      label: 'Issued record',
                      required: true,
                    },
                    {
                      name: 'recipientId',
                      label: 'Recipient',
                      required: true,
                    },
                    {
                      name: 'purpose',
                      label: 'Purpose',
                      required: true,
                      type: 'select',
                      options: [
                        { value: 'learner', label: 'Learner' },
                        { value: 'guardian', label: 'Guardian' },
                        { value: 'transfer', label: 'Transfer' },
                      ],
                    },
                    {
                      name: 'expiresAt',
                      label: 'Expires',
                      required: true,
                      type: 'datetime-local',
                    },
                  ]}
                  submitLabel="Authorize release"
                  successLabel="Credential release authorized."
                  refresh={[releases.refetch]}
                  onSubmit={async (values) =>
                    unwrap(
                      await client.POST('/api/v1/credential-releases', {
                        headers,
                        body: {
                          issuanceId: formText(values['issuanceId']).trim(),
                          recipientId: formText(values['recipientId']).trim(),
                          purpose: formText(values['purpose']) as
                            'transfer' | 'learner' | 'guardian',
                          expiresAt: new Date(
                            formText(values['expiresAt']),
                          ).toISOString(),
                          idempotencyKey: String(values.idempotencyKey),
                        },
                      }),
                    )
                  }
                />
                {(releases.data?.items ?? []).map((item) => (
                  <CredentialReleaseRow
                    key={item.id}
                    releaseId={item.id}
                    label={`${item.kind} to ${item.recipientId} (${item.state})`}
                    authorized={item.state === 'authorized'}
                    onRevoke={() =>
                      void (async () => {
                        unwrap(
                          await client.POST(
                            '/api/v1/credential-releases/{releaseId}/revocation',
                            {
                              headers,
                              params: { path: { releaseId: item.id } },
                              body: {},
                            },
                          ),
                        );
                        await releases.refetch();
                      })()
                    }
                  />
                ))}
              </>
            ) : null}
            {kind === 'health'
              ? (health.data?.items ?? []).map((item) => (
                  <Stack key={item.id}>
                    <p>
                      {item.givenName} {item.familyName}: {item.state}
                    </p>
                    {item.state === 'pending' ? (
                      <Button
                        onClick={() =>
                          void (async () => {
                            unwrap(
                              await client.POST(
                                '/api/v1/guardian-health-updates/{updateId}/decision',
                                {
                                  headers,
                                  params: { path: { updateId: item.id } },
                                  body: { decision: 'accepted' },
                                },
                              ),
                            );
                            await health.refetch();
                          })()
                        }
                      >
                        Accept health update
                      </Button>
                    ) : null}
                  </Stack>
                ))
              : null}
            {kind === 'diplomas' ? (
              <>
                <OperationForm
                  fields={[
                    {
                      name: 'studentRecordId',
                      label: 'Student record',
                      required: true,
                    },
                    {
                      name: 'decisionId',
                      label: 'Approved graduation decision',
                      required: true,
                    },
                  ]}
                  submitLabel="Issue diploma"
                  successLabel="Diploma issued."
                  refresh={[diplomas.refetch]}
                  onSubmit={async (values) =>
                    unwrap(
                      await client.POST('/api/v1/diplomas', {
                        headers,
                        body: {
                          studentRecordId: formText(
                            values['studentRecordId'],
                          ).trim(),
                          decisionId: formText(values['decisionId']).trim(),
                          idempotencyKey: String(values.idempotencyKey),
                        },
                      }),
                    )
                  }
                />
                {(diplomas.data?.items ?? []).map((item) => (
                  <Stack key={item.id}>
                    <p>
                      Diploma {item.studentNumber} {item.state ?? 'issued'}{' '}
                      {item.issuedAt}
                    </p>
                    {item.state !== 'revoked' ? (
                      <OperationForm
                        compact
                        fields={[
                          {
                            name: 'reason',
                            label: 'Revocation reason',
                            required: true,
                          },
                        ]}
                        submitLabel="Revoke diploma"
                        successLabel="Diploma revoked."
                        refresh={[diplomas.refetch]}
                        onSubmit={async (values) =>
                          unwrap(
                            await client.POST(
                              '/api/v1/diplomas/{issuanceId}/revocation',
                              {
                                headers,
                                params: { path: { issuanceId: item.id } },
                                body: {
                                  reason: formText(values['reason']).trim(),
                                  idempotencyKey: String(values.idempotencyKey),
                                },
                              },
                            ),
                          )
                        }
                      />
                    ) : null}
                  </Stack>
                ))}
              </>
            ) : null}
            {kind === 'inquiries'
              ? (inquiries.data?.items ?? []).map((item) => (
                  <Stack key={item.id}>
                    <p>
                      {item.name} · {item.email}
                    </p>
                    <p>{item.message}</p>
                  </Stack>
                ))
              : null}
            {kind === 'course-changes' && courses.error
              ? queryView(courses, 'Loading course-change requests.').kind ===
                'error'
                ? 'Course-change requests could not be loaded.'
                : null
              : null}
          </Stack>
        ),
      }}
    />
  );
}

export function RegistrarCourseChangesPage() {
  return <RegistrarSchoolPage kind="course-changes" />;
}
export function RegistrarRecordsTransferPage() {
  return <RegistrarSchoolPage kind="records-transfer" />;
}
export function RegistrarCredentialDeliveryPage() {
  return <RegistrarSchoolPage kind="credentials" />;
}
export function RegistrarHealthReviewPage() {
  return <RegistrarSchoolPage kind="health" />;
}
export function RegistrarDiplomasPage() {
  return <RegistrarSchoolPage kind="diplomas" />;
}
export function RegistrarInquiriesPage() {
  return <RegistrarSchoolPage kind="inquiries" />;
}

function CredentialReleaseRow({
  releaseId,
  label,
  authorized,
  onRevoke,
}: {
  releaseId: string;
  label: string;
  authorized: boolean;
  onRevoke: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const access = useSdkQuery(
    `${scopeKey}:credential-access:${releaseId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/credential-releases/{releaseId}/access', {
          headers,
          signal,
          params: { path: { releaseId } },
        }),
      ),
  );
  return (
    <Stack>
      <p>{label}</p>
      {authorized ? (
        <Button variant="secondary" onClick={onRevoke}>
          Revoke release
        </Button>
      ) : null}
      <ul>
        {(access.data?.items ?? []).map((item) => (
          <li key={item.id}>
            {item.action} by {item.actorId}
            {item.createdAt ? ` at ${item.createdAt}` : ''}
          </li>
        ))}
      </ul>
    </Stack>
  );
}
