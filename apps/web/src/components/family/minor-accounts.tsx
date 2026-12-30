import {
  Button,
  DisclosureSection,
  Input,
  Notice,
  Panel,
  RecordFacts,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../../lib/api.js';
import { relationshipLabels, childBody } from '../../lib/children.js';
import { formatDate } from '../../lib/format.js';
import { newPasswordErrors } from '../../lib/new-password.js';
import { useSdkQuery } from '../../lib/query.js';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from '../command-confirmation.js';
import { MutationNotice } from '../mutation-notice.js';
import { OperationForm, formText } from '../operation-form.js';

const usernamePattern = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/i;

/** Children and teenagers who named this person as their parent, the programs
 * they ask to join, and each child's sign-in. Shows nothing when there is
 * nothing to decide or manage. */
export function MinorAccountRequests({
  refresh,
}: {
  refresh: () => Promise<void>;
}) {
  const { client, scopeKey } = useScopedSdk();
  const requests = useSdkQuery(
    `${scopeKey}:guardian-requests`,
    async (signal) =>
      unwrap(await client.GET('/api/v1/me/guardian-requests', { signal })),
  );
  const signIns = useSdkQuery(`${scopeKey}:child-sign-ins`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/child-sign-ins', { signal })),
  );
  const approvals = useSdkQuery(
    `${scopeKey}:program-approvals`,
    async (signal) =>
      unwrap(await client.GET('/api/v1/me/program-approvals', { signal })),
  );
  const failed = requests.error ?? signIns.error ?? approvals.error;
  const decided = [
    requests.refetch,
    signIns.refetch,
    approvals.refetch,
    refresh,
  ];
  return (
    <>
      {failed ? (
        <Notice tone="attention">
          Your children&rsquo;s account requests could not be loaded.{' '}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void requests.refetch();
              void signIns.refetch();
              void approvals.refetch();
            }}
          >
            Retry
          </Button>
        </Notice>
      ) : null}
      {(requests.data?.items ?? []).map((item) => (
        <GuardianRequest key={item.requestId} item={item} refresh={decided} />
      ))}
      <ProgramDecisions
        items={(approvals.data?.items ?? []).filter((item) => !item.own)}
        refresh={approvals.refetch}
      />
      {(signIns.data?.items ?? [])
        .filter((item) => !item.managesOwn)
        .map((item) => (
          <ChildSignIn
            key={item.personId}
            child={item}
            refresh={signIns.refetch}
          />
        ))}
    </>
  );
}

function GuardianRequest({
  item,
  refresh,
}: {
  item: {
    requestId: string;
    givenName: string;
    familyName: string | null;
    birthDate: string;
    hasAccount: boolean;
  };
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  const params = { path: { requestId: item.requestId } };
  return (
    <Panel
      title={`${item.givenName} named you as their parent or guardian`}
      description={
        item.hasAccount
          ? 'If you agree, they ask you before they join any program. Their school confirms the relationship before you see grades or other records.'
          : 'If you agree, you choose a username and password for them next. You can turn their sign-in off at any time.'
      }
    >
      <Stack>
        <RecordFacts
          columns={2}
          items={[
            {
              label: 'Name',
              value: [item.givenName, item.familyName]
                .filter(Boolean)
                .join(' '),
            },
            { label: 'Birth date', value: formatDate(item.birthDate) },
          ]}
        />
        <OperationForm
          draftKey={item.requestId}
          fields={[
            ...(item.hasAccount
              ? []
              : [
                  {
                    name: 'familyName',
                    label: 'Their last name',
                    required: true,
                    validate: (value: unknown) =>
                      formText(value).trim().length > 80
                        ? 'Use 80 characters or fewer.'
                        : undefined,
                  },
                ]),
            {
              name: 'relationship',
              label: 'Your relationship to them',
              type: 'select' as const,
              required: true,
              options: Object.entries(relationshipLabels).map(
                ([value, label]) => ({ value, label }),
              ),
            },
          ]}
          submitLabel={`Approve ${item.givenName}`}
          successLabel="Approved."
          renderResult={() => null}
          refresh={refresh}
          onSubmit={async (values) => {
            const body = childBody({
              givenName: item.givenName,
              familyName: item.familyName ?? formText(values['familyName']),
              birthDate: item.birthDate,
              relationship: formText(values['relationship']),
            });
            if (!body) throw new Error('Choose your relationship.');
            return unwrap(
              await client.PUT(
                '/api/v1/me/guardian-requests/{requestId}/decision',
                {
                  params,
                  body: {
                    decision: 'approved',
                    relationship: body.relationship,
                    ...(item.hasAccount ? {} : { familyName: body.familyName }),
                  },
                },
              ),
            );
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={confirmation.pending}
          onClick={() =>
            confirmation.open({
              title: `Decline ${item.givenName}?`,
              description: item.hasAccount
                ? 'They keep their account, but cannot join a program without a parent or guardian.'
                : 'We delete their request. They can ask again.',
              confirmLabel: 'Decline',
              run: async () =>
                unwrap(
                  await client.PUT(
                    '/api/v1/me/guardian-requests/{requestId}/decision',
                    { params, body: { decision: 'declined' } },
                  ),
                ),
              accepted: 'Declined.',
              refresh,
            })
          }
        >
          Decline
        </Button>
        {confirmation.element}
      </Stack>
    </Panel>
  );
}

const approvalStates = {
  waiting: { label: 'Needs your answer', tone: 'attention' },
  approved: { label: 'Approved', tone: 'success' },
  declined: { label: 'Declined', tone: 'neutral' },
} as const;

function ProgramDecisions({
  items,
  refresh,
}: {
  items: readonly {
    approvalId: string;
    givenName: string;
    programName: string;
    organizationName: string;
    state: keyof typeof approvalStates;
  }[];
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const decide = useSdkMutation<unknown>();
  if (!items.length) return null;
  const send = (approvalId: string, decision: 'approved' | 'declined') =>
    void decide.execute(
      async () =>
        unwrap(
          await client.PUT(
            '/api/v1/me/program-approvals/{approvalId}/decision',
            {
              params: { path: { approvalId } },
              body: { decision },
            },
          ),
        ),
      { intent: `${approvalId}:${decision}`, refresh: [refresh] },
    );
  return (
    <Panel
      title="Programs your children want to join"
      description="They can apply and enroll once you approve. Declining later does not end a class they already joined."
    >
      <Stack>
        <RecordList
          label="Programs your children want to join"
          presentation="plain"
          empty="Nothing to approve."
        >
          {items.map((item) => (
            <RecordRow
              key={item.approvalId}
              title={item.programName}
              detail={`${item.givenName} · ${item.organizationName}`}
              status={
                <StatusBadge tone={approvalStates[item.state].tone}>
                  {approvalStates[item.state].label}
                </StatusBadge>
              }
              actions={
                <>
                  {item.state !== 'approved' ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={decide.pending}
                      aria-label={`Approve ${item.programName} for ${item.givenName}`}
                      onClick={() => send(item.approvalId, 'approved')}
                    >
                      Approve
                    </Button>
                  ) : null}
                  {item.state !== 'declined' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={decide.pending}
                      aria-label={`Decline ${item.programName} for ${item.givenName}`}
                      onClick={() => send(item.approvalId, 'declined')}
                    >
                      Decline
                    </Button>
                  ) : null}
                </>
              }
            />
          ))}
        </RecordList>
        <MutationNotice
          error={decide.error}
          refreshError={decide.refreshError}
        />
      </Stack>
    </Panel>
  );
}

function ChildSignIn({
  child,
  refresh,
}: {
  child: {
    personId: string;
    givenName: string;
    username: string | null;
    active: boolean;
  };
  refresh: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  const params = { path: { personId: child.personId } };
  return (
    <DisclosureSection
      key={child.username ?? ''}
      headingLevel="h2"
      title={`${child.givenName}\u2019s sign-in`}
      description={
        child.username
          ? `They sign in as ${child.username}. A new password signs them out everywhere.`
          : 'Optional. Choose a username and password so they can sign in themselves.'
      }
      defaultOpen={!child.username}
    >
      <Stack>
        {child.username && !child.active ? (
          <Notice tone="info">
            Their sign-in is off. Choose a new password to turn it on again.
          </Notice>
        ) : null}
        <OperationForm
          draftKey={`${child.personId}:${child.username ?? ''}`}
          fields={[
            ...(child.username
              ? []
              : [
                  {
                    name: 'username',
                    label: 'Username',
                    description:
                      'Letters, numbers, dots, dashes or underscores. Avoid their full name. It cannot change later.',
                    required: true,
                    validate: (value: unknown) =>
                      usernamePattern.test(formText(value).trim())
                        ? undefined
                        : 'Use 3 to 30 letters, numbers, dots, dashes or underscores.',
                  },
                ]),
            {
              name: 'accessCode',
              label: child.username ? 'New password' : 'Password',
              description: 'At least 12 characters.',
              required: true,
              validate: (value: unknown) =>
                newPasswordErrors(formText(value), formText(value)).error,
              renderControl: ({ id, value, onChange, disabled }) => (
                <Input
                  id={id}
                  type="password"
                  autoComplete="new-password"
                  disabled={disabled}
                  value={formText(value)}
                  onChange={(event) => onChange(event.target.value)}
                />
              ),
            },
          ]}
          submitLabel={child.username ? 'Change password' : 'Set up sign-in'}
          successLabel={
            child.username ? 'Password changed.' : 'They can sign in now.'
          }
          renderResult={() => null}
          refresh={[refresh]}
          onSubmit={async (values) =>
            unwrap(
              await client.PUT('/api/v1/me/child-sign-ins/{personId}', {
                params,
                body: {
                  username:
                    child.username ?? formText(values['username']).trim(),
                  accessCode: formText(values['accessCode']),
                },
              }),
            )
          }
        />
        {child.active ? (
          <Button
            type="button"
            variant="outline"
            disabled={confirmation.pending}
            onClick={() =>
              confirmation.open({
                title: `Turn off ${child.givenName}’s sign-in?`,
                description:
                  'They are signed out everywhere. Their classes and records stay as they are.',
                confirmLabel: 'Turn off sign-in',
                run: async () =>
                  unwrap(
                    await client.DELETE(
                      '/api/v1/me/child-sign-ins/{personId}',
                      { params },
                    ),
                  ),
                accepted: 'Their sign-in is off.',
                refresh: [refresh],
              })
            }
          >
            Turn off sign-in
          </Button>
        ) : null}
        {confirmation.element}
      </Stack>
    </DisclosureSection>
  );
}
