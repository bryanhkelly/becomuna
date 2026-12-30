import {
  Button,
  DisclosureSection,
  Input,
  Notice,
  Stack,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { invalidateSdkQuery, useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { MutationNotice } from './mutation-notice.js';
import { MyGuardians } from './my-guardians.js';
import { OperationForm, formText } from './operation-form.js';

/** Whether the signed-in person needs a parent's approval of a program, and
 * what they have been told. Someone acting for a child never does. */
export function useProgramApproval(
  program: { deploymentId: string } | { classId: string },
  forSelf: boolean,
) {
  const classId = 'classId' in program ? program.classId : undefined;
  const { client, scopeKey } = useScopedSdk();
  const query = useSdkQuery(
    `${scopeKey}:program-approval:${classId ?? ''}:${String(forSelf)}`,
    async (signal) =>
      forSelf
        ? unwrap(
            await client.GET('/api/v1/me/program-approvals', {
              signal,
              params: { query: classId ? { classId } : {} },
            }),
          )
        : undefined,
  );
  const deploymentId =
    'classId' in program
      ? (query.data?.classDeploymentId ?? undefined)
      : program.deploymentId;
  const state = query.data?.items.find(
    (item) => item.own && item.deploymentId === deploymentId,
  )?.state;
  const needed = forSelf && query.data?.needsApproval === true;
  return {
    query,
    deploymentId,
    state,
    guardianLinked: query.data?.guardianLinked === true,
    needed,
    /** True until a needed approval is given. If this could not be read, the
     * person may still try: the server refuses what is not approved. */
    blocked: needed && state !== 'approved',
  };
}

/** What someone under 18 sees before they apply or register themself. */
export function ProgramApproval({
  approval,
}: {
  approval: ReturnType<typeof useProgramApproval>;
}) {
  const { client } = useScopedSdk();
  const ask = useSdkMutation<unknown>();
  const { needed, state, guardianLinked, deploymentId, query } = approval;
  if (!needed || !deploymentId) return null;
  if (state === 'approved')
    return (
      <Stack>
        <Notice tone="success">
          Your parent or guardian approved this program.
        </Notice>
        <MyGuardians onRemoved={query.refetch} />
      </Stack>
    );
  return (
    <Stack>
      <Notice tone="info">
        {state === 'waiting'
          ? guardianLinked
            ? 'We asked your parent or guardian. You can join once they approve in My Family.'
            : 'Your request is waiting. Your parent or guardian first needs to answer the email we sent them.'
          : state === 'declined'
            ? 'Your parent or guardian declined this program. You can ask again.'
            : 'Because you are under 18, a parent or guardian approves this program before you join it.'}
      </Notice>
      {state === 'waiting' ? null : (
        <Button
          type="button"
          disabled={ask.pending}
          onClick={() =>
            void ask.execute(
              async () =>
                unwrap(
                  await client.PUT(
                    '/api/v1/me/program-approvals/programs/{deploymentId}',
                    { params: { path: { deploymentId } } },
                  ),
                ),
              { refresh: [query.refetch] },
            )
          }
        >
          {state === 'declined' ? 'Ask again' : 'Ask my parent or guardian'}
        </Button>
      )}
      <MutationNotice error={ask.error} refreshError={ask.refreshError} />
      {guardianLinked ? (
        <MyGuardians onRemoved={query.refetch} />
      ) : (
        <ParentEmail />
      )}
    </Stack>
  );
}

/** Corrects the parent's email given at sign-up. Shows nothing to someone
 * without a request that waits, was declined, or whose parent was removed. */
export function ParentEmail() {
  const { client, scopeKey } = useScopedSdk();
  const query = useSdkQuery(`${scopeKey}:parent-request`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/parent-request', { signal })),
  );
  const request = query.data?.request;
  if (!request) return null;
  return (
    <DisclosureSection
      key={request.guardianEmail}
      headingLevel="h3"
      title="Your parent or guardian’s email"
      description={
        request.declined
          ? `Nobody at ${request.guardianEmail} is acting as your parent or guardian. You can ask someone else.`
          : `We emailed ${request.guardianEmail}. If that is wrong, change it here.`
      }
      defaultOpen={request.declined}
    >
      <OperationForm
        draftKey={request.guardianEmail}
        fields={[
          {
            name: 'guardianEmail',
            label: 'Correct email',
            required: true,
            renderControl: ({ id, value, onChange, disabled }) => (
              <Input
                id={id}
                type="email"
                disabled={disabled}
                value={formText(value)}
                onChange={(event) => onChange(event.target.value)}
              />
            ),
          },
        ]}
        submitLabel="Send to this email"
        successLabel="We emailed them."
        renderResult={() => null}
        refresh={[query.refetch]}
        onSubmit={async (values) =>
          unwrap(
            await client.PUT('/api/v1/me/parent-request', {
              body: { guardianEmail: formText(values['guardianEmail']).trim() },
            }),
          )
        }
      />
    </DisclosureSection>
  );
}

/** Who acts for someone under 18, or whom they can ask, among their own
 * settings. Shows nothing to anyone else. */
export function AccountGuardians() {
  const { scopeKey } = useScopedSdk();
  return (
    <>
      <MyGuardians
        onRemoved={async () => {
          await invalidateSdkQuery(`${scopeKey}:parent-request`);
        }}
      />
      <ParentEmail />
    </>
  );
}
