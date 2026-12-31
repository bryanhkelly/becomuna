import {
  ActionDialog,
  Button,
  Field,
  Inline,
  Notice,
  Panel,
  RecordList,
  RecordRow,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { ClassRegistrationPage } from '@becomuna/brentwood/pages';
import { decodeUuidPathParam, type paths } from '@becomuna/sdk';
import { useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ProgramEntryNotice } from '../components/program-entry-notice.js';
import { accountStartHref } from '../lib/account-start.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { publicApi, unwrap } from '../lib/api.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { lastDayText } from '../lib/registration-dates.js';
import { learningDestination } from '../lib/learning-destination.js';
import { loadDeployment } from '../lib/learner-data.js';
import { isPersonalContext } from '../lib/personal-context.js';
import {
  entryWaits,
  invitationStatuses,
  useProgramAccess,
} from '../lib/program-access.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useEnrollmentApplicants } from '../lib/use-enrollment-applicants.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

type Invitation =
  paths['/api/v1/public/program-invitations/{token}']['get']['responses'][200]['content']['application/json'];

const invitationPath = (token: string) => `/program-invitations/${token}`;

function useInvitation() {
  const { token: param = '' } = useParams();
  const token = decodeUuidPathParam(param);
  const query = useSdkQuery(
    `program-invitation:${token ?? 'invalid'}`,
    async (signal) => {
      if (!token) return null;
      const result = await publicApi().GET(
        '/api/v1/public/program-invitations/{token}',
        { params: { path: { token } }, signal, cache: 'no-store' },
      );
      return result.response.status === 404 ? null : unwrap(result);
    },
  );
  return { token, query };
}

/**
 * The page behind the link in an invitation to a program, for someone who is
 * not signed in. Opening it changes nothing, so link scanners cannot answer.
 */
export function PublicProgramInvitationPage({ signIn }: { signIn: ReactNode }) {
  const [search] = useSearchParams();
  const { token, query } = useInvitation();
  if (search.has('sign-in')) return signIn;
  return (
    <InvitationFrame token={token} query={query}>
      {(invitation, address) =>
        invitation.status === 'sent'
          ? {
              participant: (
                <p>
                  {invitation.name} ({invitation.email})
                </p>
              ),
              title: 'Accept the invitation',
              answer: (
                <Stack>
                  <p>
                    Use {invitation.email} for your account, so we know the
                    invitation is yours.
                  </p>
                  <Inline wrap>
                    <Button asChild>
                      <Link to={accountStartHref('personal', address)}>
                        Create an account
                      </Link>
                    </Button>
                    <Button asChild variant="secondary">
                      <Link to={`${address}?sign-in`}>Sign in</Link>
                    </Button>
                    <DeclineInvitation
                      invitation={invitation}
                      token={token!}
                      refresh={query.refetch}
                    />
                  </Inline>
                  <Inline wrap>
                    <span>Enrolling your child?</span>
                    <Button asChild size="sm" variant="outline">
                      <Link to={accountStartHref('family', address)}>
                        Create a family account
                      </Link>
                    </Button>
                  </Inline>
                </Stack>
              ),
            }
          : {
              participant: (
                <p>
                  {invitation.name} ({invitation.email})
                </p>
              ),
              ...(invitation.status === 'accepted' ||
              invitation.status === 'joined'
                ? {
                    title: 'Continue',
                    answer: (
                      <Button asChild>
                        <Link to={`${address}?sign-in`}>
                          Sign in to continue
                        </Link>
                      </Button>
                    ),
                  }
                : {}),
            }
      }
    </InvitationFrame>
  );
}

/** The same page once signed in: accept for yourself or a child, then choose a
 * class. */
export function ProgramInvitationPage() {
  const { session, contexts, selectContext, contextPending } = useSession();
  const { token, query } = useInvitation();
  const own = contexts.find(
    (entry) =>
      entry.grantKind === 'self' && entry.personId === session?.actor.personId,
  );
  if (!isPersonalContext(session))
    return (
      <ClassRegistrationPage
        frameId="main-content"
        state={{ kind: 'loading' }}
        contextRequired={{
          message:
            'You answer an invitation as yourself. You can choose your child after switching to your own account.',
          switchAllowed: Boolean(own) && !contextPending,
          switching: contextPending,
          onSwitch: () => {
            if (own) void selectContext(own.grantId);
          },
        }}
      />
    );
  return <SignedInInvitation token={token} query={query} />;
}

function SignedInInvitation({
  token,
  query,
}: ReturnType<typeof useInvitation>) {
  const { client, context, headers, scopeKey, session } = useScopedSdk();
  const { dependents, canRepresent } = useEnrollmentApplicants();
  const [child, setChild] = useState('');
  const accept = useSdkMutation<unknown>();
  const personId = child || session?.actor.personId;
  const taken =
    query.data?.status === 'accepted' || query.data?.status === 'joined';
  const deploymentId = taken ? query.data?.deploymentId : undefined;
  const access = useProgramAccess(deploymentId, personId);
  const program = useSdkQuery(
    `${scopeKey}:invited-program:${deploymentId ?? ''}`,
    async (signal) =>
      deploymentId
        ? loadDeployment({ api: context, client }, deploymentId, signal)
        : null,
  );
  const classes = (program.data?.classes ?? []).filter(
    (item) => item.state === 'active',
  );
  const registration = (classId: string) => {
    const href = learningDestination(`/register/${classId}`, context);
    return child
      ? `${href}${href.includes('?') ? '&' : '?'}${new URLSearchParams({ personId: child })}`
      : href;
  };
  return (
    <InvitationFrame
      token={token}
      query={query}
      accepted={accept.accepted}
      actions={
        <Button asChild variant="secondary">
          <Link to="/">Home</Link>
        </Button>
      }
    >
      {(invitation) => ({
        participant: canRepresent ? (
          <Field label="Learner">
            <Select
              value={child}
              disabled={accept.pending}
              onChange={(event) => {
                setChild(event.target.value);
                accept.reset();
              }}
            >
              <option value="">Myself</option>
              {dependents.map((item) => (
                <option key={item.personId} value={item.personId}>
                  {item.givenName} {item.familyName}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <p>Myself</p>
        ),
        ...(invitation.status === 'sent'
          ? {
              title: 'Accept the invitation',
              answer: (
                <Stack>
                  {accept.error ? (
                    <Notice tone="danger" announcement="assertive">
                      {requestErrorMessage(
                        accept.error,
                        'Your answer was not saved. Try again.',
                      )}
                    </Notice>
                  ) : null}
                  <p>
                    It was sent to {invitation.email}. Accepting does not enroll
                    you yet: you choose a class next.
                  </p>
                  <Inline wrap>
                    <Button
                      type="button"
                      loading={accept.pending}
                      disabled={accept.pending || !personId}
                      onClick={() =>
                        void accept.execute(
                          async () =>
                            unwrap(
                              await client.POST(
                                '/api/v1/program-invitations/accept',
                                {
                                  headers,
                                  body: { token: token!, personId: personId! },
                                },
                              ),
                            ),
                          {
                            intent: `accept:${personId}`,
                            refresh: [query.refetch],
                          },
                        )
                      }
                    >
                      Accept
                    </Button>
                    <DeclineInvitation
                      invitation={invitation}
                      token={token!}
                      refresh={query.refetch}
                    />
                  </Inline>
                </Stack>
              ),
            }
          : taken
            ? {
                title:
                  invitation.status === 'joined' ? 'Classes' : 'Choose a class',
                answer: entryWaits(access.data) ? (
                  <ProgramEntryNotice
                    access={access.data}
                    deploymentId={invitation.deploymentId}
                    personId={personId!}
                  />
                ) : program.error ? (
                  <Notice tone="attention">
                    The classes could not be loaded. Reload the page to try
                    again.
                  </Notice>
                ) : !program.data ? (
                  <p>Loading classes.</p>
                ) : classes.length ? (
                  <Stack>
                    {access.data?.step === 'wait_until_open' ? (
                      <Notice tone="info">
                        {access.data.opensAt
                          ? `Registration opens ${formatDateTime(
                              access.data.opensAt,
                              access.data.timeZone
                                ? { timeZone: access.data.timeZone }
                                : {},
                            )}. Come back here then.`
                          : 'Registration is not open yet. Come back here later.'}
                      </Notice>
                    ) : null}
                    <RecordList label="Classes" presentation="plain">
                      {classes.map((item) => (
                        <RecordRow
                          key={item.id}
                          title={item.title}
                          status={
                            <Button asChild size="sm">
                              <Link
                                to={registration(item.id)}
                                aria-label={`Register for ${item.title}`}
                              >
                                {invitation.status === 'joined'
                                  ? 'Open'
                                  : 'Register'}
                              </Link>
                            </Button>
                          }
                        />
                      ))}
                    </RecordList>
                  </Stack>
                ) : (
                  <p>
                    No class is set up yet. Your invitation stays accepted, so
                    come back here to choose one.
                  </p>
                ),
              }
            : {}),
      })}
    </InvitationFrame>
  );
}

/** Saying no needs no account, only the emailed link. */
function DeclineInvitation({
  invitation,
  token,
  refresh,
}: {
  invitation: Invitation;
  token: string;
  refresh: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const decline = useSdkMutation<unknown>();
  return (
    <>
      <Button type="button" variant="ghost" onClick={() => setAsking(true)}>
        Decline
      </Button>
      <ActionDialog
        open={asking}
        title="Decline this invitation?"
        description={
          decline.error
            ? requestErrorMessage(
                decline.error,
                'Your answer was not saved. Try again.',
              )
            : `${invitation.organizationName} will see that you declined. To join later, ask for a new invitation.`
        }
        confirmLabel="Decline"
        destructive
        pending={decline.pending}
        onConfirm={() =>
          void decline.execute(
            async () =>
              unwrap(
                await publicApi().POST(
                  '/api/v1/public/program-invitations/{token}/decline',
                  { params: { path: { token } } },
                ),
              ),
            {
              intent: 'decline',
              refresh: [refresh],
              onAccepted: () => setAsking(false),
            },
          )
        }
        onClose={() => {
          if (!decline.pending) setAsking(false);
        }}
      />
    </>
  );
}

const explained: Readonly<Record<Invitation['status'], string>> = {
  sent: '',
  accepted: 'The invitation is accepted. Choose a class to finish joining.',
  joined: 'The invitation was accepted, and the learner has joined.',
  declined:
    'This invitation was declined. To join after all, ask the organization for a new one.',
  expired:
    'The time to accept has passed. Ask the organization to send it again.',
  withdrawn: 'The organization withdrew this invitation.',
};

/** The invitation itself: who invites, to what, when and where. */
function InvitationFrame({
  token,
  query,
  accepted = false,
  actions,
  children,
}: ReturnType<typeof useInvitation> & {
  accepted?: boolean;
  actions?: ReactNode;
  children: (
    invitation: Invitation,
    address: string,
  ) => { participant: ReactNode; title?: string; answer?: ReactNode };
}) {
  const invitation = query.data;
  if (!invitation)
    return (
      <ClassRegistrationPage
        frameId="main-content"
        onRetry={() => void query.refetch()}
        {...(actions ? { actions } : {})}
        state={
          query.loading
            ? { kind: 'loading' }
            : {
                kind: 'error',
                message: query.error
                  ? 'This invitation could not be loaded.'
                  : 'This invitation is no longer available. Ask the organization to invite you again.',
              }
        }
      />
    );
  const zone = invitation.timeZone ? { timeZone: invitation.timeZone } : {};
  const { participant, title, answer } = children(
    invitation,
    invitationPath(token!),
  );
  const status = invitationStatuses[invitation.status];
  const lastDay = lastDayText(invitation.expiresAt, invitation.timeZone);
  return (
    <ClassRegistrationPage
      frameId="main-content"
      {...(actions ? { actions } : {})}
      state={{
        kind: 'ready',
        data: {
          title: invitation.programName,
          subtitle: `${invitation.organizationName} invited you to join.`,
          status:
            invitation.status === 'sent'
              ? { label: 'You are invited', tone: 'info' }
              : invitation.status === 'accepted'
                ? { label: 'Accepted', tone: 'success' }
                : { label: status.label, tone: status.tone },
          availability: [
            ...(invitation.startsAt
              ? [
                  {
                    label: 'Starts',
                    value: formatDate(invitation.startsAt, zone),
                  },
                ]
              : []),
            ...(invitation.endsAt
              ? [{ label: 'Ends', value: formatDate(invitation.endsAt, zone) }]
              : []),
            ...(invitation.siteNames.length
              ? [{ label: 'Where', value: invitation.siteNames.join(', ') }]
              : []),
            ...(invitation.status === 'sent'
              ? [{ label: 'Last day to accept', value: lastDay }]
              : []),
          ],
          participant,
          ...(invitation.message && invitation.status === 'sent'
            ? {
                entitlement: (
                  <Panel
                    title={`A message from ${invitation.organizationName}`}
                  >
                    <p className="prompt-block">{invitation.message}</p>
                  </Panel>
                ),
              }
            : {}),
          ...(invitation.summary
            ? {
                help: (
                  <Panel title="About the program">
                    <p>{invitation.summary}</p>
                  </Panel>
                ),
              }
            : {}),
          registrationStatus:
            invitation.status === 'sent' ? (
              <p>Not answered yet. The last day to accept is {lastDay}.</p>
            ) : (
              <Notice
                tone={
                  invitation.status === 'accepted' ||
                  invitation.status === 'joined'
                    ? 'success'
                    : 'info'
                }
                {...(accepted ? { announcement: 'polite' as const } : {})}
              >
                {explained[invitation.status]}
              </Notice>
            ),
          ...(answer
            ? {
                participation: answer,
                participationTitle: title ?? 'Answer the invitation',
              }
            : {}),
        },
      }}
    />
  );
}
