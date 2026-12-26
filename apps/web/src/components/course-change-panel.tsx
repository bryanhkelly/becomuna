import { Select, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { RecordAction, RecordList } from './school-operations.js';

const kinds = {
  add: 'Add a class',
  drop: 'Drop a class',
  withdraw: 'Withdraw from a class',
} as const;

function ClassSelect({
  id,
  learnerId,
  kind,
  value,
  disabled,
  onChange,
}: {
  id: string;
  learnerId: string;
  kind: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const classes = useSdkQuery(
    `${scopeKey}:course-change-classes:${learnerId}`,
    async (signal) =>
      learnerId
        ? unwrap(
            await client.GET('/api/v1/course-change-classes', {
              headers,
              signal,
              params: { query: { learnerId } },
            }),
          )
        : { items: [], nextCursor: null },
  );
  const options = (classes.data?.items ?? []).filter(
    (item) => item.placed === (kind !== 'add'),
  );
  const prompt =
    !learnerId || !kind
      ? 'Choose the learner and request first'
      : classes.loading
        ? 'Loading classes'
        : classes.error
          ? 'Classes could not be loaded'
          : options.length
            ? 'Select a class'
            : kind === 'add'
              ? 'No class is open to add'
              : 'No class to leave';
  return (
    <Select
      id={id}
      required
      disabled={disabled || !learnerId || !kind}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{prompt}</option>
      {learnerId && kind
        ? options.map((item) => (
            <option key={item.classId} value={item.classId}>
              {item.classTitle}, {item.programTitle}
            </option>
          ))
        : null}
    </Select>
  );
}

/** Request, approve and follow a learner's class changes. */
export function CourseChangePanel({
  learners,
}: {
  learners: readonly { value: string; label: string }[];
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const requests = useSdkQuery(
    `${scopeKey}:my-course-changes`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/course-change-requests', {
          headers,
          signal,
        }),
      ),
  );
  const only = learners.length === 1 ? learners[0]?.value : undefined;
  return (
    <Stack>
      <OperationForm
        draftKey={learners.map((item) => item.value).join(',')}
        fields={[
          {
            name: 'learnerId',
            label: 'Learner',
            required: true,
            type: 'select',
            options: learners,
            ...(only ? { initialValue: only } : {}),
          },
          {
            name: 'kind',
            label: 'Request',
            required: true,
            type: 'select',
            options: Object.entries(kinds).map(([value, label]) => ({
              value,
              label,
            })),
          },
          {
            name: 'classId',
            label: 'Class',
            required: true,
            resetOn: ['learnerId', 'kind'],
            renderControl: ({ id, value, onChange, disabled, values }) => (
              <ClassSelect
                id={id}
                learnerId={formText(values['learnerId'])}
                kind={formText(values['kind'])}
                value={formText(value)}
                disabled={disabled}
                onChange={onChange}
              />
            ),
          },
        ]}
        submitLabel="Send course-change request"
        successLabel="Course-change request sent."
        refresh={[requests.refetch]}
        onSubmit={async (values) =>
          unwrap(
            await client.POST('/api/v1/course-change-requests', {
              headers,
              body: {
                learnerId: formText(values['learnerId']),
                kind: formText(values['kind']) as keyof typeof kinds,
                classId: formText(values['classId']),
                idempotencyKey: String(values.idempotencyKey),
              },
            }),
          )
        }
      />
      <RecordList
        query={requests}
        items={requests.data?.items}
        empty="No course-change requests."
      >
        {(item) => (
          <Stack key={item.id}>
            <p>
              {item.givenName} {item.familyName}:{' '}
              {kinds[item.kind as keyof typeof kinds] ?? item.kind},{' '}
              {item.classTitle} ({item.state})
              {item.state === 'open' && item.guardianState === 'pending'
                ? '. Waiting for guardian approval.'
                : ''}
            </p>
            {item.canApprove
              ? (['approved', 'declined'] as const).map((decision) => (
                  <RecordAction
                    key={decision}
                    label={`${decision === 'approved' ? 'Approve' : 'Decline'} ${item.classTitle} for ${item.givenName}`}
                    accepted={`Request ${decision}.`}
                    secondary={decision === 'declined'}
                    refresh={[requests.refetch]}
                    run={async () =>
                      unwrap(
                        await client.POST(
                          '/api/v1/course-change-requests/{requestId}/guardian-decision',
                          {
                            headers,
                            params: { path: { requestId: item.id } },
                            body: { decision },
                          },
                        ),
                      )
                    }
                  />
                ))
              : null}
          </Stack>
        )}
      </RecordList>
    </Stack>
  );
}
