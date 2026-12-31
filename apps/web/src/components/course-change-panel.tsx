import { Select, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useMyCourseChanges } from '../lib/family-queries.js';
import { useSdkQuery } from '../lib/query.js';
import {
  courseChangeNextStep,
  decisionLabels,
  requestStatus,
} from '../lib/request-status.js';
import { RequestSummary } from './request-summary.js';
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

/** A request to add, drop or withdraw from a class, for one learner. */
export function CourseChangeForm({
  learnerId,
  initial = {},
}: {
  learnerId: string;
  initial?: { kind?: keyof typeof kinds; classId?: string };
}) {
  const { client, headers } = useScopedSdk();
  const requests = useMyCourseChanges();
  return (
    <OperationForm
      compact
      draftKey={`${learnerId}:${initial.kind ?? ''}:${initial.classId ?? ''}`}
      fields={[
        {
          name: 'kind',
          label: 'Request',
          required: true,
          type: 'select',
          options: Object.entries(kinds).map(([value, label]) => ({
            value,
            label,
          })),
          ...(initial.kind ? { initialValue: initial.kind } : {}),
        },
        {
          name: 'classId',
          label: 'Class',
          required: true,
          resetOn: ['kind'],
          ...(initial.classId ? { initialValue: initial.classId } : {}),
          renderControl: ({ id, value, onChange, disabled, values }) => (
            <ClassSelect
              id={id}
              learnerId={learnerId}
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
              learnerId,
              kind: formText(values['kind']) as keyof typeof kinds,
              classId: formText(values['classId']),
              idempotencyKey: String(values.idempotencyKey),
            },
          }),
        )
      }
    />
  );
}

/** One learner's class-change requests, with a guardian's pending approvals. */
export function CourseChangeRequests({
  learnerId,
  waitingOnly = false,
}: {
  learnerId: string;
  /** Only the requests this account can approve now. */
  waitingOnly?: boolean;
}) {
  const { client, headers } = useScopedSdk();
  const requests = useMyCourseChanges();
  const items = requests.data?.items.filter(
    (item) => item.learnerId === learnerId && (!waitingOnly || item.canApprove),
  );
  return (
    <RecordList
      query={requests}
      items={items}
      empty="No course-change requests."
    >
      {(item) => (
        <Stack key={item.id}>
          <p>
            {kinds[item.kind as keyof typeof kinds] ?? item.kind},{' '}
            {item.classTitle}
          </p>
          <RequestSummary
            status={requestStatus(item.state)}
            askedAt={item.createdAt}
            next={courseChangeNextStep(item)}
          />
          {item.canApprove
            ? (['approved', 'declined'] as const).map((decision) => (
                <RecordAction
                  key={decision}
                  label={`${decision === 'approved' ? decisionLabels.approve : decisionLabels.decline} ${item.classTitle} for ${item.givenName}`}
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
  );
}

/** Request and follow one learner's class changes. */
export function CourseChangePanel({ learnerId }: { learnerId: string }) {
  return (
    <Stack>
      <CourseChangeForm learnerId={learnerId} />
      <CourseChangeRequests learnerId={learnerId} />
    </Stack>
  );
}
