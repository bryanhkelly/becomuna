import { RecordFacts } from '@becomuna/brentwood';
import { OperationForm, formText } from './operation-form.js';
import { unwrap } from '../lib/api.js';
import {
  referenceError,
  type AssessmentLifecycle,
  type FormReceipt,
} from '../lib/assessment-authoring.js';
import { purposeLabels } from '../lib/assessment-labels.js';
import { formatDateTime } from '../lib/format.js';
import {
  localDateTimeInput,
  localDateTimeInstant,
} from '../lib/personal-calendar.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** Create a draft administration of a published assessment version in a Class. */
export function AssessmentAdministrationForm({
  classId,
  form,
  update,
}: {
  classId: string;
  /** The published form authored in this visit, if any. */
  form: FormReceipt | undefined;
  update: (next: (current: AssessmentLifecycle) => AssessmentLifecycle) => void;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <OperationForm
      draftKey={`assessment-administration:${classId}:${form?.versionId ?? ''}`}
      submitLabel="Create administration"
      successLabel="Administration created as a draft."
      fields={[
        ...(form
          ? []
          : [
              {
                name: 'assessmentVersionId',
                label: 'Published assessment version reference',
                required: true,
                description:
                  'Assessment versions have no directory yet. Use the reference from the publication receipt.',
                validate: referenceError,
              },
            ]),
        {
          name: 'purpose',
          label: 'Purpose',
          type: 'select',
          required: true,
          initialValue: 'assessed',
          options: [
            { value: 'assessed', label: purposeLabels.assessed },
            { value: 'formative', label: purposeLabels.formative },
          ],
          description:
            'Only assessed results can be adopted into the gradebook.',
        },
        {
          name: 'opensAt',
          label: 'Opens at',
          type: 'datetime-local',
          required: true,
          initialValue: localDateTimeInput(new Date().toISOString()),
        },
        {
          name: 'closesAt',
          label: 'Closes at (optional)',
          type: 'datetime-local',
        },
        {
          name: 'requiresAccessGrant',
          label: 'Learners need an individual access grant',
          type: 'checkbox',
          initialValue: true,
        },
        {
          name: 'requiresResultReview',
          label: 'Results need independent review before adoption',
          type: 'checkbox',
          initialValue: true,
        },
      ]}
      onSubmit={async (values) => {
        const assessmentVersionId =
          form?.versionId ?? formText(values['assessmentVersionId']).trim();
        const closes = formText(values['closesAt']).trim();
        const purpose =
          values['purpose'] === 'formative' ? 'formative' : 'assessed';
        const body = {
          assessmentVersionId,
          opensAt: localDateTimeInstant(values['opensAt']),
          ...(closes ? { closesAt: localDateTimeInstant(closes) } : {}),
          purpose,
          requiresAccessGrant: values['requiresAccessGrant'] === true,
          requiresResultReview: values['requiresResultReview'] === true,
          idempotencyKey: values.idempotencyKey,
        } as const;
        const receipt = unwrap(
          await client.POST(
            '/api/v1/classes/{classId}/assessment-administrations',
            { headers, params: { path: { classId } }, body },
          ),
        );
        return { ...receipt, body };
      }}
      renderResult={(receipt) => (
        <RecordFacts
          columns={1}
          items={[
            {
              id: 'opens',
              label: 'Opens at',
              value: formatDateTime(receipt.body.opensAt),
            },
          ]}
        />
      )}
      onSuccess={(receipt) =>
        update((state) => ({
          ...state,
          administration: {
            administrationId: receipt.administrationId,
            assessmentVersionId: receipt.assessmentVersionId,
            title: state.form?.title ?? 'Assessment administration',
            purpose: receipt.body.purpose,
            requiresAccessGrant: receipt.body.requiresAccessGrant,
            requiresResultReview: receipt.body.requiresResultReview,
            state: 'draft',
          },
          scorers: [],
          grants: [],
        }))
      }
    />
  );
}
