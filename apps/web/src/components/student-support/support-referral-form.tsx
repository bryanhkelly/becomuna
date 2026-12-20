import { unwrap } from '../../lib/api.js';
import { learnerSupportPath } from '../../lib/student-support.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import {
  OperationForm,
  formText,
  type OperationField,
} from '../operation-form.js';
import { personField } from '../record-selectors.js';

type Name = 'personId' | 'reason';

/**
 * Refers a learner to student support. A teacher refers a learner in their
 * class (`classId`); a support coordinator may refer any enrolled learner.
 * The referral opens in the coordinators' caseload for triage.
 */
export function SupportReferralForm({
  operationId,
  organizationId,
  learner,
  classId,
  coordinator,
  refresh = [],
}: {
  operationId: string;
  organizationId: string;
  /** The learner the page is about; otherwise the form asks for one. */
  learner?: { personId: string; name: string };
  classId: string | null;
  /** The viewer coordinates support, so the result links to the learner's support. */
  coordinator: boolean;
  refresh?: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const fields: OperationField<Name>[] = [
    ...(learner
      ? []
      : [
          personField<Name>(
            { name: 'personId', label: 'Learner', required: true },
            organizationId,
            { roleCode: 'learner' },
          ),
        ]),
    {
      name: 'reason',
      label: 'Reason for referral',
      type: 'textarea',
      required: true,
      description:
        'Describe the learning or wellbeing concern, its impact and what has been tried. Report urgent safety concerns separately.',
    },
  ];
  return (
    <OperationForm<Name, { referralId: string }>
      draftKey={`support-referral:${operationId}:${learner?.personId ?? ''}:${classId ?? ''}`}
      compact={Boolean(learner)}
      fields={fields}
      submitLabel="Refer for support"
      successLabel="Referral received for triage. This is not confirmation that support has started."
      renderResult={() => null}
      refresh={refresh}
      {...(coordinator && learner
        ? {
            nextActions: () => [
              {
                href: learnerSupportPath(learner.personId),
                label: 'Open learner support',
              },
            ],
          }
        : {})}
      onSubmit={async (values) =>
        unwrap(
          await client.POST('/api/v1/student-support-referrals', {
            headers,
            body: {
              operationId,
              personId: learner?.personId ?? formText(values['personId']),
              classId,
              reason: formText(values['reason']).trim(),
              idempotencyKey: values.idempotencyKey,
            },
          }),
        )
      }
    />
  );
}
