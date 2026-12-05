import {
  EmptyState,
  WorkspaceNotice,
  WorkspacePanel,
  WorkspaceShell,
} from '@becomuna/brentwood';
import { formText, OperationForm } from '../components/operation-form';
import { apiHeaders, createApi, requestId, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';

export function CompletionPage() {
  const { context, configured } = useApiContext();
  const api = createApi(context);
  return (
    <WorkspaceShell
      eyebrow="APP-02 / Completion policy"
      title="Completion and academic distinction"
      subtitle="Participation, a released grade, completion, and awarded credit are different facts."
      width="wide"
    >
      {!configured ? (
        <EmptyState
          title="Connect an authorized session"
          description="Completion policy publication and adoption require verified authority."
        />
      ) : (
        <>
          <WorkspaceNotice tone="info">
            Noncredit Classes may have graded assignments and assessed outcomes.
            Policy publication never records learner completion or awards
            academic credit.
          </WorkspaceNotice>
          <div className="operations-grid">
            <WorkspacePanel title="Publish completion policy">
              <OperationForm
                fields={[
                  {
                    name: 'ownerId',
                    label: 'Owner ID',
                    required: true,
                    initialValue: context.organizationId,
                  },
                  { name: 'code', label: 'Policy code', required: true },
                  {
                    name: 'revision',
                    label: 'Revision',
                    required: true,
                    type: 'number',
                    initialValue: 1,
                  },
                  {
                    name: 'requiresCourseCompletion',
                    label: 'Requires course completion',
                    type: 'checkbox',
                  },
                  {
                    name: 'requiresVerifiedTime',
                    label: 'Requires verified time',
                    type: 'checkbox',
                  },
                  {
                    name: 'minimumVerifiedMinutes',
                    label: 'Minimum verified minutes',
                    type: 'number',
                  },
                  {
                    name: 'rules',
                    label: 'Additional rules JSON',
                    type: 'textarea',
                    initialValue: '{}',
                  },
                ]}
                submitLabel="Publish policy"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST('/api/v1/completion-policies', {
                      headers: apiHeaders(context),
                      body: {
                        ownerId: String(values['ownerId']),
                        code: String(values['code']),
                        revision: Number(values['revision']),
                        requiresCourseCompletion: Boolean(
                          values['requiresCourseCompletion'],
                        ),
                        requiresVerifiedTime: Boolean(
                          values['requiresVerifiedTime'],
                        ),
                        minimumVerifiedMinutes:
                          Number(values['minimumVerifiedMinutes']) || null,
                        rules: JSON.parse(String(values['rules'])) as Record<
                          string,
                          unknown
                        >,
                        idempotencyKey: requestId(),
                      },
                    }),
                  )
                }
              />
            </WorkspacePanel>
            <WorkspacePanel
              title="Adopt Class completion policy"
              description="Pins the exact policy version for this native Class."
            >
              <OperationForm
                fields={[
                  { name: 'classId', label: 'Class ID', required: true },
                  { name: 'policyId', label: 'Policy ID', required: true },
                  {
                    name: 'validFrom',
                    label: 'Valid from',
                    type: 'datetime-local',
                  },
                ]}
                submitLabel="Adopt policy"
                onSubmit={async (values) =>
                  unwrap(
                    await api.POST(
                      '/api/v1/classes/{classId}/completion-policy-adoptions',
                      {
                        params: {
                          path: { classId: String(values['classId']) },
                        },
                        headers: apiHeaders(context),
                        body: {
                          policyId: String(values['policyId']),
                          ...(formText(values['validFrom'])
                            ? {
                                validFrom: new Date(
                                  formText(values['validFrom']),
                                ).toISOString(),
                              }
                            : {}),
                          idempotencyKey: requestId(),
                        },
                      },
                    ),
                  )
                }
              />
            </WorkspacePanel>
          </div>
        </>
      )}
    </WorkspaceShell>
  );
}
