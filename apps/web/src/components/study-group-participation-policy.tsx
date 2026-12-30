import {
  DisclosureSection,
  Notice,
  Panel,
  RecordFacts,
  Typography,
} from '@becomuna/brentwood';
import { apiHeaders, unwrap } from '../lib/api.js';
import { isAccessRefusal, requestErrorMessage } from '../lib/api-error.js';
import { formatDate } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

/**
 * The policy guardians read and agree to before a child joins one of the
 * class's study groups. Until a manager publishes one, no learner under 18
 * can join.
 */
export function StudyGroupParticipationPolicy({
  classId,
}: {
  classId: string;
}) {
  const { client, context, headers, scopeKey } = useScopedSdk();
  const policies = useSdkQuery(
    `${scopeKey}:study-group-policies:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/classes/{classId}/study-group-participation-policies',
          { headers, signal, params: { path: { classId } } },
        ),
      ),
  );
  // A site leader manages one site, not the organization's policies.
  if (isAccessRefusal(policies.error)) return null;
  const items = policies.data?.items ?? [];
  return (
    <Panel
      title="Study group permission"
      description="Learners under 18 join a study group once their guardian reads this policy and agrees to it."
    >
      {policies.error != null ? (
        <Notice tone="danger">
          The policy is unavailable: {requestErrorMessage(policies.error)}
        </Notice>
      ) : items.length === 0 ? (
        <RecordFacts
          items={[
            {
              label: 'Policy',
              value: policies.data
                ? 'None. Only adults can join.'
                : 'Loading...',
            },
          ]}
        />
      ) : (
        items.map((policy) => (
          <div key={policy.policyId}>
            <RecordFacts
              items={[
                { label: 'Policy', value: policy.policyVersion },
                { label: 'Published', value: formatDate(policy.publishedAt) },
                {
                  label: 'Groups using it',
                  value: String(policy.activeGroups),
                },
              ]}
            />
            {policy.policyText ? (
              <DisclosureSection title={`Read ${policy.policyVersion}`}>
                {policy.policyText
                  .split('\n')
                  .filter((line) => line.trim())
                  .map((line, index) => (
                    <Typography as="p" variant="reading" key={index}>
                      {line}
                    </Typography>
                  ))}
              </DisclosureSection>
            ) : (
              <Notice tone="attention">
                This policy has only a name, so guardians cannot agree to it.
                Publish one with its text.
              </Notice>
            )}
          </div>
        ))
      )}
      <OperationForm
        compact
        fields={[
          {
            name: 'policyVersion',
            label: 'Policy name',
            description:
              'Such as Study group rules 2027. Groups that already have a policy with text keep it.',
            required: true,
          },
          {
            name: 'policyText',
            label: 'What guardians agree to',
            type: 'textarea',
            description:
              'Guardians read exactly this before they decide. It cannot be changed later; publish a new policy instead.',
            required: true,
          },
        ]}
        submitLabel="Publish policy"
        successLabel="Policy published. Guardians can now read it and decide."
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/study-group-participation-policies',
              {
                headers: apiHeaders(context),
                params: { path: { classId } },
                body: {
                  policyVersion: formText(values['policyVersion']).trim(),
                  policyText: formText(values['policyText']).trim(),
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
