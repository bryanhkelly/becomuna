import { Notice, Panel, RecordFacts } from '@becomuna/brentwood';
import { apiHeaders, unwrap } from '../lib/api.js';
import { isAccessRefusal, requestErrorMessage } from '../lib/api-error.js';
import { useRecordChoices } from '../lib/record-choice-queries.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

/**
 * The policy guardians agree to before a child joins one of the class's study
 * groups. Until a manager publishes one, no learner under 18 can join.
 */
export function StudyGroupParticipationPolicy({
  classId,
}: {
  classId: string;
}) {
  const { client, context } = useScopedSdk();
  const policies = useRecordChoices(
    context.organizationId ?? '',
    'participation_policy',
  );
  const names = (policies.data?.items ?? [])
    .filter((policy) => policy.relatedId === classId)
    .map((policy) => policy.label);
  // A site leader manages one site, not the organization's policies.
  if (isAccessRefusal(policies.error)) return null;
  return (
    <Panel
      title="Study group permission"
      description="Learners under 18 join a study group once their guardian agrees to this policy."
    >
      {policies.error != null ? (
        <Notice tone="danger">
          The policy is unavailable: {requestErrorMessage(policies.error)}
        </Notice>
      ) : (
        <RecordFacts
          items={[
            {
              label: 'Policy',
              value: policies.data
                ? names.join(', ') || 'None. Only adults can join.'
                : 'Loading...',
            },
          ]}
        />
      )}
      <OperationForm
        compact
        fields={[
          {
            name: 'policyVersion',
            label: 'Policy name',
            description:
              'Guardians see this name when they decide, such as Study group rules 2027. Groups that already have a policy keep it.',
            required: true,
          },
        ]}
        submitLabel="Publish policy"
        successLabel="Policy published. Guardians can now decide."
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/study-group-participation-policies',
              {
                headers: apiHeaders(context),
                params: { path: { classId } },
                body: {
                  policyVersion: formText(values['policyVersion']).trim(),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          )
        }
        refresh={[policies.refetch]}
      />
    </Panel>
  );
}
