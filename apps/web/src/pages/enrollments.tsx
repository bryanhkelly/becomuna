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
import { Link, useSearchParams } from 'react-router-dom';
import { deploymentRecordLink } from '../lib/person-record-links.js';
import { OperationForm } from '../components/operation-form';
import { personField, recordField } from '../components/record-selectors.js';
import { RegistrarAdmissionQueue } from '../components/registrar-admission-queue.js';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { useSdkQuery } from '../lib/query';
import { useSession } from '../lib/session';
import { recordPath } from '../lib/record-routes.js';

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
  const organizationId = context.organizationId ?? '';
  // Arriving from a class, person or offering keeps that record selected.
  const [search] = useSearchParams();
  const selectedClassId = search.get('classId') ?? '';
  const selectedPersonId = search.get('personId') ?? '';
  const selectedDeploymentId = search.get('deploymentId') ?? '';
  const learner = personField(
    {
      name: 'personId',
      label: 'Learner',
      required: true,
      initialValue: selectedPersonId,
    },
    organizationId,
  );
  const classChoice = recordField(
    {
      name: 'classId',
      label: 'Class',
      required: true,
      initialValue: selectedClassId,
    },
    organizationId,
    'class',
  );
  const deploymentChoice = recordField(
    {
      name: 'deploymentId',
      label: 'Program offering',
      required: true,
      initialValue: selectedDeploymentId,
    },
    organizationId,
    'deployment',
  );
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
      title="Admissions and capacity"
      subtitle="Applications, held seats, waitlists and enrollments for your classes."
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
              caption="Enrollments and class placements."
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
                    <Link
                      to={recordPath({ kind: 'class', classId: row.classId })}
                    >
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
                  render: (row) => (
                    <Link to={deploymentRecordLink(row.deploymentId).href}>
                      <code>{row.deploymentId}</code>
                    </Link>
                  ),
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
            Consent acceptance and revocation belong to the represented learner
            or their representative. Staff cannot give consent on their behalf.
          </Notice>
          <RegistrarAdmissionQueue review />
          <div className="operations-grid">
            <Panel title="Submit application">
              <OperationForm
                compact
                fields={[deploymentChoice, learner]}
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
              title="Enroll in Class"
              description="Uses the common credit/noncredit participation lifecycle."
            >
              <OperationForm
                compact
                fields={[
                  learner,
                  classChoice,
                  {
                    name: 'creditMode',
                    label: 'Participation mode',
                    required: true,
                    type: 'select',
                    initialValue: 'noncredit',
                    options: creditModes,
                  },
                  {
                    name: 'admissionOfferId',
                    label: 'Admission offer reference',
                    description: 'Only when enrolling from an accepted offer.',
                  },
                  {
                    name: 'repeatAuthorizationId',
                    label: 'Repeat authorization reference',
                    description:
                      'Only when the learner is repeating this class.',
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
                  learner,
                  classChoice,
                  {
                    name: 'creditMode',
                    label: 'Participation mode',
                    required: true,
                    type: 'select',
                    initialValue: 'noncredit',
                    options: creditModes,
                  },
                  {
                    name: 'admissionOfferId',
                    label: 'Admission offer reference',
                    description: 'Only when enrolling from an accepted offer.',
                  },
                  {
                    name: 'repeatAuthorizationId',
                    label: 'Repeat authorization reference',
                    description:
                      'Only when the learner is repeating this class.',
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
                  learner,
                  classChoice,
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
                  learner,
                  {
                    name: 'creditMode',
                    label: 'Participation mode',
                    required: true,
                    type: 'select',
                    initialValue: 'noncredit',
                    options: creditModes,
                  },
                  {
                    name: 'admissionOfferId',
                    label: 'Admission offer reference',
                    description: 'Only when enrolling from an accepted offer.',
                  },
                  {
                    name: 'repeatAuthorizationId',
                    label: 'Repeat authorization reference',
                    description:
                      'Only when the learner is repeating this class.',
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
                  recordField(
                    {
                      name: 'targetClassId',
                      label: 'Move to class',
                      required: true,
                    },
                    organizationId,
                    'class',
                  ),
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
                  deploymentChoice,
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
                  classChoice,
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
