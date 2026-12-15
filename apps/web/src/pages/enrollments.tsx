import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  Notice,
  Panel,
  WorkspaceShell,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { OperationForm } from '../components/operation-form';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSdkQuery } from '../lib/query';
import { useSession } from '../lib/session';

const creditModes = [
  { value: 'noncredit', label: 'Noncredit' },
  { value: 'credit', label: 'Credit' },
  { value: 'audit', label: 'Audit' },
];

export function EnrollmentsPage() {
  const { scopeKey } = useSession();
  return <EnrollmentWorkspace key={scopeKey} scopeKey={scopeKey} />;
}

function EnrollmentWorkspace({ scopeKey }: { scopeKey: string }) {
  const { context, configured, client: api } = useApiContext();
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const cursor = cursorHistory.at(-1);
  const query = useSdkQuery(
    `${scopeKey}:enrollments:${cursor ?? 'first'}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/enrollments', {
          params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );
  const refresh = () => void query.refetch();

  return (
    <WorkspaceShell
      eyebrow="APP-02 / Enrollment operations"
      title="Admissions, capacity, and participation"
      subtitle="Application, approval, consent, reservation, enrollment, and active participation remain distinct lifecycle facts."
      width="wide"
      actions={
        <Button type="button" variant="secondary" onClick={refresh}>
          Refresh
        </Button>
      }
    >
      {!configured ? (
        <EmptyState
          title="Connect an authorized session"
          description="Enrollment projections and commands require a verified actor and scoped operation."
        />
      ) : (
        <QueryState
          loading={
            query.loading ? 'Loading enrollment placements...' : undefined
          }
          error={query.error instanceof Error ? query.error.message : undefined}
          onRetry={refresh}
        >
          <Panel
            title="Enrollment placements"
            description="History and class placement readback for the current actor scope."
          >
            <DirectoryTable
              label="Enrollment placements"
              caption="Authoritative enrollment and native Class placement facts."
              rows={query.data?.items ?? []}
              rowKey={(row) => row.classEnrollmentId}
              columns={[
                {
                  id: 'enrollment',
                  title: 'Enrollment',
                  render: (row) => <code>{row.enrollmentId}</code>,
                },
                {
                  id: 'class',
                  title: 'Class placement',
                  render: (row) => (
                    <Link to={`/classes/${row.classId}`}>
                      <code>{row.classEnrollmentId}</code>
                    </Link>
                  ),
                },
                {
                  id: 'state',
                  title: 'State',
                  render: (row) => <StatusBadge>{row.state}</StatusBadge>,
                },
                { id: 'mode', title: 'Mode', render: (row) => row.creditMode },
                {
                  id: 'deployment',
                  title: 'Deployment',
                  render: (row) => <code>{row.deploymentId}</code>,
                },
              ]}
              empty={
                <EmptyState
                  title="No enrollment placements"
                  description="A decision, seat hold, or waitlist entry is not an enrollment."
                />
              }
            />
            <div className="inline-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={query.loading || cursorHistory.length === 0}
                onClick={() =>
                  setCursorHistory((history) => history.slice(0, -1))
                }
              >
                Previous page
              </Button>
              <span>Page {cursorHistory.length + 1}</span>
              <Button
                type="button"
                variant="secondary"
                disabled={query.loading || !query.data?.nextCursor}
                onClick={() => {
                  const next = query.data?.nextCursor;
                  if (next) setCursorHistory((history) => [...history, next]);
                }}
              >
                Next page
              </Button>
            </div>
          </Panel>

          <Notice tone="info">
            Consent acceptance and revocation belong to the represented
            authorized learner or representative. This operator console does not
            collect it on their behalf.
          </Notice>

          {context.operationId ? (
            <AdmissionQueuePanel
              operationId={context.operationId}
              scopeKey={scopeKey}
            />
          ) : null}

          <div className="operations-grid">
            <Panel title="Submit application">
              <OperationForm
                compact
                fields={[
                  {
                    name: 'deploymentId',
                    label: 'Deployment ID',
                    required: true,
                  },
                  { name: 'personId', label: 'Person ID', required: true },
                ]}
                submitLabel="Submit application"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/applications', {
                      headers: apiHeaders(context),
                      body: {
                        deploymentId: String(values['deploymentId']),
                        personId: String(values['personId']),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    }),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel
              title="Decide application"
              description="Approval does not guarantee a seat or entitlement."
            >
              <OperationForm
                compact
                fields={[
                  {
                    name: 'applicationId',
                    label: 'Application ID',
                    required: true,
                  },
                  {
                    name: 'decision',
                    label: 'Decision',
                    required: true,
                    type: 'select',
                    options: [
                      { value: 'admit', label: 'Admit' },
                      { value: 'deny', label: 'Deny' },
                      { value: 'waitlist', label: 'Waitlist' },
                      { value: 'defer', label: 'Defer' },
                    ],
                  },
                  {
                    name: 'reason',
                    label: 'Reason',
                    required: true,
                    type: 'textarea',
                  },
                ]}
                submitLabel="Record decision"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST(
                      '/api/v1/applications/{applicationId}/decisions',
                      {
                        params: {
                          path: {
                            applicationId: String(values['applicationId']),
                          },
                        },
                        headers: apiHeaders(context),
                        body: {
                          decision: String(values['decision']) as
                            'admit' | 'deny' | 'waitlist' | 'defer',
                          reason: String(values['reason']),
                          idempotencyKey: String(values['idempotencyKey']),
                        },
                      },
                    ),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel
              title="Enroll in Class"
              description="Uses the common credit/noncredit participation lifecycle."
            >
              <OperationForm
                compact
                fields={[
                  { name: 'personId', label: 'Person ID', required: true },
                  { name: 'classId', label: 'Class ID', required: true },
                  {
                    name: 'creditMode',
                    label: 'Participation mode',
                    required: true,
                    type: 'select',
                    initialValue: 'noncredit',
                    options: creditModes,
                  },
                  { name: 'admissionOfferId', label: 'Admission offer ID' },
                  {
                    name: 'repeatAuthorizationId',
                    label: 'Repeat authorization ID',
                  },
                ]}
                submitLabel="Enroll"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/class-enrollments', {
                      headers: apiHeaders(context),
                      body: {
                        personId: String(values['personId']),
                        classId: String(values['classId']),
                        creditMode: String(values['creditMode']) as
                          'credit' | 'noncredit' | 'audit',
                        ...(String(values['admissionOfferId'])
                          ? {
                              admissionOfferId: String(
                                values['admissionOfferId'],
                              ),
                            }
                          : {}),
                        ...(String(values['repeatAuthorizationId'])
                          ? {
                              repeatAuthorizationId: String(
                                values['repeatAuthorizationId'],
                              ),
                            }
                          : {}),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    }),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel
              title="Hold a seat"
              description="The returned reservation is authoritative. No client timer is inferred."
            >
              <OperationForm
                compact
                fields={[
                  { name: 'personId', label: 'Person ID', required: true },
                  { name: 'classId', label: 'Class ID', required: true },
                  {
                    name: 'creditMode',
                    label: 'Participation mode',
                    required: true,
                    type: 'select',
                    initialValue: 'noncredit',
                    options: creditModes,
                  },
                  { name: 'admissionOfferId', label: 'Admission offer ID' },
                  {
                    name: 'repeatAuthorizationId',
                    label: 'Repeat authorization ID',
                  },
                ]}
                submitLabel="Hold seat"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/seat-reservations', {
                      headers: apiHeaders(context),
                      body: {
                        personId: String(values['personId']),
                        classId: String(values['classId']),
                        creditMode: String(values['creditMode']) as
                          'credit' | 'noncredit' | 'audit',
                        ...(String(values['admissionOfferId'])
                          ? {
                              admissionOfferId: String(
                                values['admissionOfferId'],
                              ),
                            }
                          : {}),
                        ...(String(values['repeatAuthorizationId'])
                          ? {
                              repeatAuthorizationId: String(
                                values['repeatAuthorizationId'],
                              ),
                            }
                          : {}),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    }),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel title="Join waitlist">
              <OperationForm
                compact
                fields={[
                  { name: 'personId', label: 'Person ID', required: true },
                  { name: 'classId', label: 'Class ID', required: true },
                  {
                    name: 'creditMode',
                    label: 'Participation mode',
                    required: true,
                    type: 'select',
                    initialValue: 'noncredit',
                    options: creditModes,
                  },
                ]}
                submitLabel="Join waitlist"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/waitlist-entries', {
                      headers: apiHeaders(context),
                      body: {
                        personId: String(values['personId']),
                        classId: String(values['classId']),
                        creditMode: String(values['creditMode']) as
                          'credit' | 'noncredit' | 'audit',
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    }),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel
              title="Claim held seat"
              description="Rechecks current consent, authority, replay state, and reservation state server-side."
            >
              <OperationForm
                compact
                fields={[
                  {
                    name: 'reservationId',
                    label: 'Reservation ID',
                    required: true,
                  },
                  { name: 'personId', label: 'Person ID', required: true },
                  {
                    name: 'creditMode',
                    label: 'Participation mode',
                    required: true,
                    type: 'select',
                    initialValue: 'noncredit',
                    options: creditModes,
                  },
                  { name: 'admissionOfferId', label: 'Admission offer ID' },
                  {
                    name: 'repeatAuthorizationId',
                    label: 'Repeat authorization ID',
                  },
                ]}
                submitLabel="Claim seat"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST(
                      '/api/v1/seat-reservations/{reservationId}/claim',
                      {
                        params: {
                          path: {
                            reservationId: String(values['reservationId']),
                          },
                        },
                        headers: apiHeaders(context),
                        body: {
                          personId: String(values['personId']),
                          creditMode: String(values['creditMode']) as
                            'credit' | 'noncredit' | 'audit',
                          ...(String(values['admissionOfferId'])
                            ? {
                                admissionOfferId: String(
                                  values['admissionOfferId'],
                                ),
                              }
                            : {}),
                          ...(String(values['repeatAuthorizationId'])
                            ? {
                                repeatAuthorizationId: String(
                                  values['repeatAuthorizationId'],
                                ),
                              }
                            : {}),
                          idempotencyKey: String(values['idempotencyKey']),
                        },
                      },
                    ),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel
              title="Release held seat"
              description="Promotion, if any, comes only from the authoritative response."
            >
              <OperationForm
                compact
                fields={[
                  {
                    name: 'reservationId',
                    label: 'Reservation ID',
                    required: true,
                  },
                ]}
                submitLabel="Release seat"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST(
                      '/api/v1/seat-reservations/{reservationId}/release',
                      {
                        params: {
                          path: {
                            reservationId: String(values['reservationId']),
                          },
                        },
                        headers: apiHeaders(context),
                      },
                    ),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel title="Withdraw Class enrollment">
              <OperationForm
                compact
                submitTone="danger"
                fields={[
                  {
                    name: 'classEnrollmentId',
                    label: 'Class enrollment ID',
                    required: true,
                  },
                ]}
                submitLabel="Withdraw"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST(
                      '/api/v1/class-enrollments/{classEnrollmentId}/withdrawal',
                      {
                        params: {
                          path: {
                            classEnrollmentId: String(
                              values['classEnrollmentId'],
                            ),
                          },
                        },
                        headers: apiHeaders(context),
                      },
                    ),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel
              title="Transfer enrollment"
              description="Preserves source and destination lineage; the target must independently permit placement."
            >
              <OperationForm
                compact
                fields={[
                  {
                    name: 'classEnrollmentId',
                    label: 'Source enrollment ID',
                    required: true,
                  },
                  {
                    name: 'targetClassId',
                    label: 'Target Class ID',
                    required: true,
                  },
                ]}
                submitLabel="Transfer"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST(
                      '/api/v1/class-enrollments/{classEnrollmentId}/transfer',
                      {
                        params: {
                          path: {
                            classEnrollmentId: String(
                              values['classEnrollmentId'],
                            ),
                          },
                        },
                        headers: apiHeaders(context),
                        body: {
                          targetClassId: String(values['targetClassId']),
                          idempotencyKey: String(values['idempotencyKey']),
                        },
                      },
                    ),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel
              title="Authorize repeat"
              description="Creates a distinct permitted attempt without duplicating the learner."
            >
              <OperationForm
                compact
                fields={[
                  {
                    name: 'priorClassEnrollmentId',
                    label: 'Prior Class enrollment ID',
                    required: true,
                  },
                ]}
                submitLabel="Authorize repeat"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/class-repeat-authorizations', {
                      headers: apiHeaders(context),
                      body: {
                        priorClassEnrollmentId: String(
                          values['priorClassEnrollmentId'],
                        ),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    }),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel title="Open cohort">
              <OperationForm
                compact
                fields={[
                  {
                    name: 'deploymentId',
                    label: 'Deployment ID',
                    required: true,
                  },
                  { name: 'code', label: 'Cohort code', required: true },
                  { name: 'title', label: 'Cohort title', required: true },
                  { name: 'capacity', label: 'Capacity', type: 'number' },
                ]}
                submitLabel="Open cohort"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/cohorts', {
                      headers: apiHeaders(context),
                      body: {
                        deploymentId: String(values['deploymentId']),
                        code: String(values['code']),
                        title: String(values['title']),
                        capacity: Number(values['capacity']) || null,
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    }),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel
              title="Join cohort"
              description="Membership does not grant Class access or create participation unless the API does so."
            >
              <OperationForm
                compact
                fields={[
                  { name: 'cohortId', label: 'Cohort ID', required: true },
                  {
                    name: 'enrollmentId',
                    label: 'Enrollment ID',
                    required: true,
                  },
                ]}
                submitLabel="Join cohort"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/cohorts/{cohortId}/members', {
                      params: {
                        path: { cohortId: String(values['cohortId']) },
                      },
                      headers: apiHeaders(context),
                      body: {
                        enrollmentId: String(values['enrollmentId']),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    }),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>

            <Panel title="Associate cohort Class">
              <OperationForm
                compact
                fields={[
                  { name: 'cohortId', label: 'Cohort ID', required: true },
                  { name: 'classId', label: 'Class ID', required: true },
                ]}
                submitLabel="Associate Class"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/cohorts/{cohortId}/classes', {
                      params: {
                        path: { cohortId: String(values['cohortId']) },
                      },
                      headers: apiHeaders(context),
                      body: {
                        classId: String(values['classId']),
                        idempotencyKey: String(values['idempotencyKey']),
                      },
                    }),
                  )
                }
                refresh={[query.refetch]}
              />
            </Panel>
          </div>
        </QueryState>
      )}
    </WorkspaceShell>
  );
}

function AdmissionQueuePanel({
  operationId,
  scopeKey,
}: {
  operationId: string;
  scopeKey: string;
}) {
  const { context, client: api } = useApiContext();
  const queue = useSdkQuery(
    `${scopeKey}:registrar-admissions:${operationId}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/operations/{operationId}/applications', {
          params: { path: { operationId }, query: { limit: 50 } },
          headers: apiHeaders(context),
          signal,
        }),
      ),
  );

  return (
    <Panel
      title="Admission queue"
      description="Scoped deployment applications for this operation workspace."
      actions={
        <Button
          type="button"
          variant="secondary"
          onClick={() => void queue.refetch()}
        >
          Refresh queue
        </Button>
      }
    >
      <QueryState
        loading={queue.loading ? 'Loading admission queue...' : undefined}
        error={queue.error instanceof Error ? queue.error.message : undefined}
        onRetry={() => void queue.refetch()}
      >
        <DirectoryTable
          label="Pending and decided applications"
          caption="Applicant name, deployment, status, and latest decision."
          rows={queue.data?.items ?? []}
          rowKey={(row) => row.applicationId}
          columns={[
            {
              id: 'applicant',
              title: 'Applicant',
              render: (row) => `${row.givenName} ${row.familyName}`.trim(),
            },
            {
              id: 'deployment',
              title: 'Deployment',
              render: (row) => row.deploymentName || row.deploymentId,
            },
            {
              id: 'state',
              title: 'Status',
              render: (row) => <StatusBadge>{row.state}</StatusBadge>,
            },
            {
              id: 'decision',
              title: 'Decision',
              render: (row) => row.decision ?? '—',
            },
            {
              id: 'application',
              title: 'Application',
              render: (row) => <code>{row.applicationId}</code>,
            },
          ]}
          empty={
            <EmptyState
              title="No applications in queue"
              description="Applications appear after learners submit for credit-eligible deployments."
            />
          }
        />
      </QueryState>
    </Panel>
  );
}
