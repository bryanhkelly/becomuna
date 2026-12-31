import { momentOfInput } from '../lib/calendar-time.js';
import { DisclosureSection } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';

/**
 * Lets one learner submit again: returns the work they sent, or accepts work
 * they never sent. The learner is notified with the note and the last time.
 */
export function ReopenWork({
  classId,
  evaluationId,
  submissionId,
  learner,
  ahead = false,
  refresh,
}: {
  classId: string;
  evaluationId: string;
  /** The latest submission; absent when nothing was submitted. */
  submissionId?: string;
  learner: string;
  /** The work is not late yet, so this is a later date and not late work. */
  ahead?: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const action = ahead ? 'Give more time' : 'Accept late work';
  return (
    <DisclosureSection
      title={submissionId ? 'Return for revision' : action}
      description={`${learner} is notified and can submit until the time you set.`}
      headingLevel="h4"
    >
      <OperationForm
        compact
        fields={[
          {
            name: 'note',
            label: submissionId ? 'What to change' : 'Note to the learner',
            type: 'textarea',
            required: true,
            validate: (value) =>
              formText(value).trim().length > 2000
                ? 'Use 2,000 characters or fewer.'
                : undefined,
          },
          {
            name: 'submitBy',
            label: 'Submit by',
            type: 'datetime-local',
            required: true,
            validate: (value) =>
              (momentOfInput(value)?.getTime() ?? 0) > Date.now()
                ? undefined
                : 'Choose a time that is still ahead.',
          },
        ]}
        submitLabel={submissionId ? 'Return work' : action}
        successLabel={
          ahead ? `${learner} has more time.` : `${learner} can submit again.`
        }
        refresh={[refresh]}
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/classes/{classId}/evaluations/{evaluationId}/reopenings',
              {
                headers,
                params: { path: { classId, evaluationId } },
                body: {
                  ...(submissionId ? { submissionId } : {}),
                  note: formText(values.note).trim(),
                  submitBy: localDateTimeInstant(formText(values.submitBy)),
                  idempotencyKey: values.idempotencyKey,
                },
              },
            ),
          )
        }
      />
    </DisclosureSection>
  );
}
