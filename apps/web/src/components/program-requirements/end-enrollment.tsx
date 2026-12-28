import {
  DisclosureSection,
  Notice,
  Panel,
  RecordFacts,
  Stack,
} from '@becomuna/brentwood';
import { ApiRequestError } from '../../lib/api-error.js';
import { unwrap } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { OperationForm, formText } from '../operation-form.js';

/** Enrollment staff record that a learner left the program. */
export function EndEnrollment({
  enrollmentId,
  learner,
  programName,
  refresh,
}: {
  enrollmentId: string;
  learner: string;
  programName: string;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  return (
    <DisclosureSection
      title="End this enrollment"
      description={`When ${learner} leaves ${programName}.`}
      headingLevel="h4"
    >
      <Stack>
        <Notice tone="attention">
          This ends {learner}’s place in every class of the program today and
          offers each seat to the next person waiting. Attendance, grades and
          other records are kept. It cannot be undone: to return, {learner}{' '}
          enrolls again.
        </Notice>
        <OperationForm
          fields={[
            {
              name: 'kind',
              label: 'What happened',
              type: 'select',
              required: true,
              options: [
                { value: 'withdrawn', label: 'Withdrew' },
                { value: 'transferred', label: 'Moved to another school' },
              ],
            },
            {
              name: 'destination',
              label: 'New school',
              description: 'Only when they moved to another school.',
              validate: (value, values) => {
                const text = formText(value).trim();
                if (text.length > 200) return 'Use 200 characters or fewer.';
                return values['kind'] === 'transferred' && !text
                  ? 'Enter the new school.'
                  : undefined;
              },
            },
            {
              name: 'reason',
              label: 'Reason',
              type: 'textarea',
              required: true,
              description: 'Kept on the enrollment. Families do not see it.',
              validate: (value) =>
                formText(value).trim().length > 2000
                  ? 'Use 2,000 characters or fewer.'
                  : undefined,
            },
          ]}
          submitLabel="End enrollment"
          submitTone="danger"
          successLabel="Enrollment ended."
          refresh={[refresh]}
          onSubmit={async (values) => {
            const kind = formText(values.kind);
            if (kind !== 'withdrawn' && kind !== 'transferred')
              throw new Error('Choose what happened.');
            return unwrap(
              await client.POST('/api/v1/enrollments/{enrollmentId}/exit', {
                headers,
                params: { path: { enrollmentId } },
                body: {
                  kind,
                  reason: formText(values.reason).trim(),
                  destination:
                    kind === 'transferred'
                      ? formText(values.destination).trim()
                      : null,
                  idempotencyKey: values.idempotencyKey,
                },
              }),
            );
          }}
        />
      </Stack>
    </DisclosureSection>
  );
}

/** Why and how an enrollment ended, when staff recorded it. */
export function EnrollmentExit({
  enrollmentId,
  ended,
}: {
  enrollmentId: string;
  ended: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const exit = useSdkQuery(
    `${scopeKey}:enrollment-exit:${enrollmentId}:${ended}`,
    async (signal) => {
      if (!ended) return null;
      try {
        return unwrap(
          await client.GET('/api/v1/enrollments/{enrollmentId}/exit', {
            headers,
            signal,
            params: { path: { enrollmentId } },
          }),
        );
      } catch (error) {
        // An enrollment that ended before exits were recorded has none.
        if (
          error instanceof ApiRequestError &&
          error.body?.code === 'not_found'
        )
          return null;
        throw error;
      }
    },
  );
  if (exit.error)
    return (
      <Notice tone="attention">
        How this enrollment ended could not be read. Reload the page to try
        again.
      </Notice>
    );
  if (!exit.data) return null;
  return (
    <Panel title="How this enrollment ended">
      <RecordFacts
        columns={2}
        items={[
          {
            label: 'What happened',
            value:
              exit.data.kind === 'transferred'
                ? `Moved to ${exit.data.destination ?? 'another school'}`
                : 'Withdrew',
          },
          { label: 'Reason', value: exit.data.reason },
          { label: 'Classes ended', value: String(exit.data.classesEnded) },
          {
            label: 'Recorded',
            value: `${exit.data.recordedBy}, ${formatDateTime(exit.data.recordedAt)}`,
          },
        ]}
      />
    </Panel>
  );
}
