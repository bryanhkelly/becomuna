import { DisclosureSection, Notice, Stack } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { loadDeployment } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { placementReason, placementReasonField } from './placement-reason.js';

/** Staff put an admitted person in a class of the program they applied to. */
export function PlaceAdmittedLearner({
  deploymentId,
  personId,
  offerId,
  name,
  refresh,
}: {
  deploymentId: string;
  personId: string;
  offerId: string;
  name: string;
  refresh: () => Promise<void>;
}) {
  const { client, context, headers, scopeKey } = useScopedSdk();
  const program = useSdkQuery(
    `${scopeKey}:admitted-classes:${deploymentId}`,
    (signal) => loadDeployment({ api: context, client }, deploymentId, signal),
  );
  const classes = (program.data?.classes ?? []).filter(
    (item) => item.state === 'active',
  );
  return (
    <DisclosureSection
      title="Enroll in a class"
      description={`${name} can also choose a class themselves while registration is open. After it closes only you can enroll them, and the class history shows that.`}
      headingLevel="h4"
    >
      <Stack>
        {program.error ? (
          <Notice tone="attention">
            The classes could not be loaded. Reload the page to try again.
          </Notice>
        ) : program.data && !classes.length ? (
          <Notice tone="info">
            This program has no class yet.{' '}
            <Link to={recordPath({ kind: 'deployment', deploymentId })}>
              Open the program
            </Link>
          </Notice>
        ) : null}
        {classes.length ? (
          <OperationForm
            fields={[
              {
                name: 'classId',
                label: 'Class',
                type: 'select',
                required: true,
                initialValue: classes.length === 1 ? classes[0]!.id : '',
                options: classes.map((item) => ({
                  value: item.id,
                  label: item.title,
                })),
              },
              {
                name: 'creditMode',
                label: 'Takes the class',
                type: 'select',
                required: true,
                initialValue: program.data?.creditEligible
                  ? 'credit'
                  : 'noncredit',
                options: [
                  ...(program.data?.creditEligible
                    ? [{ value: 'credit', label: 'For credit' }]
                    : []),
                  { value: 'noncredit', label: 'Not for credit' },
                  { value: 'audit', label: 'As a listener (audit)' },
                ],
              },
              placementReasonField,
            ]}
            submitLabel="Enroll"
            successLabel={`${name} is enrolled.`}
            refresh={[refresh]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/class-enrollments', {
                  headers,
                  body: {
                    personId,
                    classId: formText(values.classId),
                    creditMode: formText(values.creditMode) as
                      'credit' | 'noncredit' | 'audit',
                    admissionOfferId: offerId,
                    ...placementReason(values.placementReason),
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              )
            }
          />
        ) : null}
      </Stack>
    </DisclosureSection>
  );
}
