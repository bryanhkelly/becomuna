import { Notice, Panel, RecordFacts } from '@becomuna/brentwood';
import { OperationForm } from './operation-form';
import { apiHeaders, unwrap } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { requestErrorMessage } from '../lib/api-error.js';
import { useSdkQuery } from '../lib/query';
import { useSession } from '../lib/session.js';

type AgeClassification = 'adult_only' | 'minor_only' | 'all_ages';

const designations: Record<AgeClassification, string> = {
  adult_only: '18+',
  minor_only: 'Under 18',
  all_ages: 'All ages',
};

function pickupLabel(value: boolean | null): string {
  if (value === null) return 'Not designated';
  return value ? 'Authorized pickup required' : 'Learners may leave alone';
}

/** Class age designation: who may enroll and how learners leave the room. */
export function ClassAgePolicy({ classId }: { classId: string }) {
  const { context, client: api } = useApiContext();
  const { scopeKey } = useSession();
  const policy = useSdkQuery(
    `${scopeKey}:class-age-policy:${classId}`,
    async (signal) =>
      unwrap(
        await api.GET('/api/v1/classes/{classId}/age-policy', {
          signal,
          params: { path: { classId } },
          headers: apiHeaders(context),
        }),
      ),
  );
  const current = policy.data;
  return (
    <Panel
      title="Age designation"
      description="Enrollment eligibility and room departure follow this designation."
    >
      {policy.error != null ? (
        <Notice tone="danger">
          Age designation is unavailable: {requestErrorMessage(policy.error)}
        </Notice>
      ) : (
        <RecordFacts
          columns={2}
          items={[
            {
              label: 'Designation',
              value: current?.ageClassification
                ? designations[current.ageClassification]
                : 'Not designated',
            },
            {
              label: 'Departure',
              value: pickupLabel(current?.authorizedPickupRequired ?? null),
            },
          ]}
        />
      )}
      {current?.canManage ? (
        <OperationForm
          compact
          fields={[
            {
              name: 'ageClassification',
              label: 'Age designation',
              required: true,
              type: 'select',
              initialValue: current.ageClassification ?? 'all_ages',
              options: [
                { value: 'adult_only', label: designations.adult_only },
                { value: 'minor_only', label: designations.minor_only },
                { value: 'all_ages', label: designations.all_ages },
              ],
            },
            {
              name: 'authorizedPickupRequired',
              label: 'Authorized pickup required',
              description:
                'Learners under 18 are released only to an authorized collector. Not used for 18+ Classes.',
              type: 'checkbox',
              initialValue: current.authorizedPickupRequired ?? true,
            },
          ]}
          submitLabel="Set age designation"
          onSubmit={async (values) => {
            const ageClassification = String(
              values['ageClassification'],
            ) as AgeClassification;
            return unwrap(
              await api.PUT('/api/v1/classes/{classId}/age-policy', {
                params: { path: { classId } },
                headers: apiHeaders(context),
                body: {
                  ageClassification,
                  authorizedPickupRequired:
                    ageClassification !== 'adult_only' &&
                    Boolean(values['authorizedPickupRequired']),
                  idempotencyKey: String(values['idempotencyKey']),
                },
              }),
            );
          }}
          refresh={[policy.refetch]}
        />
      ) : null}
    </Panel>
  );
}
