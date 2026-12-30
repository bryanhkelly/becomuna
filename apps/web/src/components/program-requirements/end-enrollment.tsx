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
import {
  exitChoices,
  exitReasons,
  isTransfer,
  readExitChoice,
} from '../../lib/school-letters.js';
import { useExitCodes } from '../../lib/use-exit-codes.js';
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
  const { client, headers, session } = useScopedSdk();
  const codes = useExitCodes(session?.workspace.operationId || '');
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
        {codes.error ? (
          <Notice tone="attention">
            Your state’s codes could not be read, so only standard reasons are
            offered. Reload the page to try again.
          </Notice>
        ) : null}
        <OperationForm
          fields={[
            {
              name: 'why',
              label: 'Why they are leaving',
              description: codes.data?.length
                ? 'Your state’s codes are first.'
                : 'A standard reason, used in reports.',
              type: 'select',
              required: true,
              options: exitChoices(codes.data ?? []),
            },
            {
              name: 'destination',
              label: 'New school',
              description: 'Only when they moved to another school.',
              validate: (value, values) => {
                const text = formText(value).trim();
                if (text.length > 200) return 'Use 200 characters or fewer.';
                const why = readExitChoice(
                  formText(values['why']),
                  codes.data ?? [],
                );
                return why && isTransfer(why.reason) && !text
                  ? 'Enter the new school.'
                  : undefined;
              },
            },
            {
              name: 'reason',
              label: 'Notes',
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
            const why = readExitChoice(formText(values.why), codes.data ?? []);
            if (!why) throw new Error('Choose why they are leaving.');
            return unwrap(
              await client.POST('/api/v1/enrollments/{enrollmentId}/exit', {
                headers,
                params: { path: { enrollmentId } },
                body: {
                  ...why.body,
                  reason: formText(values.reason).trim(),
                  destination: isTransfer(why.reason)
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
  const { client, headers, scopeKey, session } = useScopedSdk();
  const codes = useExitCodes(ended ? session?.workspace.operationId || '' : '');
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
          {
            label: 'Reason',
            value: exit.data.code
              ? `${exit.data.code.code}: ${exit.data.code.name}`
              : exit.data.standardReason
                ? exitReasons[exit.data.standardReason]
                : 'Missing',
          },
          { label: 'Notes', value: exit.data.reason },
          { label: 'Classes ended', value: String(exit.data.classesEnded) },
          {
            label: 'Recorded',
            value: `${exit.data.recordedBy}, ${formatDateTime(exit.data.recordedAt)}`,
          },
        ]}
      />
      <DisclosureSection
        title={exit.data.standardReason ? 'Correct the reason' : 'Add a reason'}
        headingLevel="h4"
      >
        <OperationForm
          compact
          fields={[
            {
              name: 'why',
              label: 'Why they left',
              type: 'select',
              required: true,
              options: exitChoices(codes.data ?? [], exit.data.kind),
            },
          ]}
          submitLabel="Save reason"
          successLabel="Reason saved."
          refresh={[exit.refetch]}
          onSubmit={async (values) => {
            const why = readExitChoice(formText(values.why), codes.data ?? []);
            if (!why) throw new Error('Choose why they left.');
            return unwrap(
              await client.PUT(
                '/api/v1/enrollments/{enrollmentId}/exit/reason',
                {
                  headers,
                  params: { path: { enrollmentId } },
                  body: why.body,
                },
              ),
            );
          }}
        />
      </DisclosureSection>
    </Panel>
  );
}
