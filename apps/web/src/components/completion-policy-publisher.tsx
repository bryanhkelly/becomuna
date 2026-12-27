import { Panel, RecordList, RecordRow, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import {
  completionPolicySummary,
  nextPolicyRevision,
} from '../lib/class-completion.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

/**
 * Publishes a rule for completing classes. Policies belong to the
 * organization, and each class then chooses one. The published list is read
 * through a class, because that is where the API returns it.
 */
export function CompletionPolicyPublisher({ classId }: { classId?: string }) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const organizationId = session?.workspace.organizationId ?? '';
  const settings = useSdkQuery(
    `${scopeKey}:completion-policies:${classId ?? 'none'}`,
    async (signal) =>
      classId
        ? unwrap(
            await client.GET('/api/v1/classes/{classId}/completion', {
              headers,
              signal,
              params: { path: { classId } },
            }),
          ).policyOptions
        : [],
  );
  const policies = settings.data ?? [];
  return (
    <Stack>
      {policies.length ? (
        <Panel
          title="Published policies"
          description="Any class can use one of these, on its Completion tab."
        >
          <RecordList
            label="Published completion policies"
            presentation="plain"
          >
            {policies.map((policy) => (
              <RecordRow
                key={policy.policyId}
                title={policy.code}
                context={`Revision ${policy.revision}`}
                detail={completionPolicySummary(policy)}
              />
            ))}
          </RecordList>
        </Panel>
      ) : null}
      <Panel
        title="Publish a completion policy"
        description="What a learner must do before their completion of a class can be recorded. To change a policy, publish it again with the same name; classes keep the revision they chose."
      >
        <OperationForm
          compact
          fields={[
            { name: 'code', label: 'Policy name', required: true },
            {
              name: 'course',
              label: 'Every course activity is done',
              type: 'checkbox',
            },
            {
              name: 'grade',
              label: 'A final grade is recorded',
              type: 'checkbox',
            },
            {
              name: 'minutes',
              label: 'Verified learning minutes',
              description: 'Leave empty when time does not matter.',
              type: 'number',
              validate: (value) =>
                formText(value) &&
                !(
                  Number.isInteger(Number(formText(value))) &&
                  Number(formText(value)) > 0
                )
                  ? 'Enter a whole number above zero.'
                  : undefined,
            },
          ]}
          submitLabel="Publish policy"
          successLabel="Completion policy published."
          renderResult={(result: { code: string; revision: number }) => (
            <p>
              {result.code}, revision {result.revision}. Choose it on a
              class&apos;s Completion tab.
            </p>
          )}
          refresh={[settings.refetch]}
          onSubmit={async (values) => {
            const code = formText(values['code']).trim();
            const minutes = Number(formText(values['minutes'])) || null;
            return unwrap(
              await client.POST('/api/v1/completion-policies', {
                headers,
                body: {
                  ownerId: organizationId,
                  code,
                  revision: nextPolicyRevision(policies, code),
                  requiresCourseCompletion: values['course'] === true,
                  requiresVerifiedTime: minutes !== null,
                  minimumVerifiedMinutes: minutes,
                  rules:
                    values['grade'] === true
                      ? { requiresFinalGrade: true }
                      : {},
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            );
          }}
        />
      </Panel>
    </Stack>
  );
}
