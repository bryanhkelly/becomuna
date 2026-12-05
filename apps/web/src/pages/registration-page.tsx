import {
  Button,
  Field,
  Select,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { loadRegistration } from '../lib/learner-data.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import {
  enrollmentDependents,
  registrationActions,
} from '../lib/registration-state.js';
import { useSession } from '../lib/session.js';

type CreditMode = 'credit' | 'noncredit' | 'audit';

export function RegistrationPage() {
  const { classId = '' } = useParams();
  const { session, contexts, selectContext, contextPending, scopeKey } =
    useSession();
  const selfGrant = contexts.find(
    (entry) =>
      entry.grantKind === 'self' && entry.personId === session?.actor.personId,
  );
  if (!isPersonalContext(session)) {
    return (
      <PageFrame id="main-content" width="reading" tabIndex={-1}>
        <PageHeader
          eyebrow="Class registration"
          title="Choose your own context"
        />
        <WorkspacePanel title="Restore your own context">
          <WorkspaceNotice tone="info">
            Registration must be attributed to the signed-in person. Guardians
            can select an authorized dependent after switching to their own
            context.
          </WorkspaceNotice>
          <Button
            type="button"
            loading={contextPending}
            disabled={!selfGrant || contextPending}
            onClick={() => {
              if (selfGrant) void selectContext(selfGrant.grantId);
            }}
          >
            Switch to my own context
          </Button>
        </WorkspacePanel>
      </PageFrame>
    );
  }
  return (
    <RegistrationJourney key={`${scopeKey}:${classId}`} classId={classId} />
  );
}

function RegistrationJourney({ classId }: { classId: string }) {
  const { context } = useApiContext();
  const { session, headers, organizationHeaders, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const registration = useSdkQuery(
    `${scopeKey}:registration:${classId}`,
    (signal) => loadRegistration({ api: context, client }, classId, signal),
  );
  const canRepresent = Boolean(
    session?.workspace.capabilities.includes('guardian_relationship'),
  );
  const authorities = useSdkQuery(
    `${scopeKey}:registration:guardian-authorities`,
    async (signal) => {
      if (!canRepresent) return [];
      const result = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/guardian-authorities', {
              headers: organizationHeaders,
              signal,
              params: {
                query: { limit: 100, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal },
      );
      if (!result.complete) {
        throw new Error(
          'The full list of guardian authorities could not be loaded.',
        );
      }
      return result.items;
    },
  );
  const [selectedPerson, setSelectedPerson] = useState('');
  const dependents = enrollmentDependents(authorities.data || [], Date.now());
  const personId = selectedPerson || session?.actor.personId;
  const authorizedSelection = Boolean(
    personId &&
    (!selectedPerson ||
      (canRepresent &&
        !authorities.loading &&
        !authorities.error &&
        dependents.some((item) => item.personId === selectedPerson))),
  );
  const [creditMode, setCreditMode] = useState<CreditMode>('noncredit');
  const [reservationId, setReservationId] = useState<string>();
  const [pending, setPending] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const [confirmedPeople, setConfirmedPeople] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [waitlistedPeople, setWaitlistedPeople] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const ownEnrollment = useSdkQuery(
    `${scopeKey}:registration:own-enrollment:${classId}`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/classes/{classId}/learning-progress',
        {
          headers,
          signal,
          params: { path: { classId } },
        },
      );
      if (response.response.status === 404) return null;
      return unwrap(response);
    },
  );
  const confirmed = Boolean(
    personId &&
    (confirmedPeople.has(personId) ||
      (!selectedPerson && ownEnrollment.data?.classEnrollmentId)),
  );
  const waitlisted = Boolean(personId && waitlistedPeople.has(personId));

  function markConfirmed(id: string) {
    setConfirmedPeople((current) => new Set([...current, id]));
    setWaitlistedPeople((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    void ownEnrollment.refetch();
  }
  const inFlight = useRef(false);
  const replayKeys = useRef(new Map<string, string>());

  function begin(action: string) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setPending(action);
    setError(undefined);
    setMessage(undefined);
    return true;
  }

  function finish() {
    inFlight.current = false;
    setPending(undefined);
  }

  function intentKey(action: string) {
    const intent = JSON.stringify([
      action,
      classId,
      personId,
      creditMode,
      reservationId,
    ]);
    const existing = replayKeys.current.get(intent);
    if (existing) return existing;
    const next = requestId();
    replayKeys.current.set(intent, next);
    return next;
  }

  function resetSelection() {
    setMessage(undefined);
    setError(undefined);
  }

  async function enroll() {
    if (!session || !personId || !authorizedSelection || !begin('enroll'))
      return;
    try {
      const result = unwrap(
        await client.POST('/api/v1/class-enrollments', {
          headers,
          body: {
            personId,
            classId,
            creditMode,
            idempotencyKey: intentKey('enroll'),
          },
        }),
      );
      if (result.state === 'active') markConfirmed(personId);
      setMessage(`Enrollment status: ${result.state}.`);
      await registration.refetch();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Registration could not be completed.',
      );
      await registration.refetch();
    } finally {
      finish();
    }
  }

  async function holdSeat() {
    if (!session || !personId || !authorizedSelection || !begin('hold')) return;
    try {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations', {
          headers,
          body: {
            personId,
            classId,
            creditMode,
            idempotencyKey: intentKey('hold'),
          },
        }),
      );
      setReservationId(
        result.state === 'held' ? result.reservationId : undefined,
      );
      setMessage(`Seat reservation is ${result.state}.`);
      await registration.refetch();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'The seat could not be held.',
      );
    } finally {
      finish();
    }
  }

  async function joinWaitlist() {
    if (!session || !personId || !authorizedSelection || !begin('waitlist'))
      return;
    try {
      const result = unwrap(
        await client.POST('/api/v1/waitlist-entries', {
          headers,
          body: {
            personId,
            classId,
            creditMode,
            idempotencyKey: intentKey('waitlist'),
          },
        }),
      );
      if (result.state === 'waiting' || result.state === 'offered') {
        setWaitlistedPeople((current) => new Set([...current, personId]));
      }
      setMessage(`Waitlist status: ${result.state}.`);
      await registration.refetch();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The waitlist could not be joined.',
      );
    } finally {
      finish();
    }
  }

  async function releaseSeat() {
    if (!reservationId || !begin('release')) return;
    try {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations/{reservationId}/release', {
          headers,
          params: { path: { reservationId } },
        }),
      );
      setReservationId(undefined);
      replayKeys.current.clear();
      setMessage(`Reservation is ${result.state}.`);
      await registration.refetch();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The held seat could not be released.',
      );
    } finally {
      finish();
    }
  }

  async function claimSeat() {
    if (
      !session ||
      !personId ||
      !authorizedSelection ||
      !reservationId ||
      !begin('claim')
    )
      return;
    try {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          headers,
          params: { path: { reservationId } },
          body: {
            personId,
            creditMode,
            idempotencyKey: intentKey('claim'),
          },
        }),
      );
      setReservationId(undefined);
      if (result.reservationState === 'consumed') markConfirmed(personId);
      setMessage(
        result.reservationState === 'consumed'
          ? `Enrollment confirmed (${result.creditMode}).`
          : `Reservation ${result.reservationState}.`,
      );
      await registration.refetch();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The reservation could not be claimed.',
      );
    } finally {
      finish();
    }
  }

  const ready = Boolean(
    session &&
    authorizedSelection &&
    !registration.loading &&
    !registration.error &&
    (Boolean(selectedPerson) ||
      (!ownEnrollment.loading && !ownEnrollment.error)) &&
    !pending &&
    !confirmed &&
    !waitlisted &&
    (creditMode !== 'credit' || registration.data?.creditEligible),
  );
  const actions = registrationActions({
    ready,
    windowState: registration.data?.windowState,
    remaining: registration.data?.remaining,
    reservationId,
  });

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Class registration"
        title={registration.data?.title || 'Check registration'}
        subtitle="Choose who is attending, review availability, and confirm participation."
        actions={
          <Button asChild variant="secondary">
            <Link to="/discover">Back to discovery</Link>
          </Button>
        }
      />
      <QueryState
        loading={
          registration.loading ? 'Loading registration status.' : undefined
        }
        error={
          registration.error instanceof Error
            ? registration.error.message
            : undefined
        }
        onRetry={() => void registration.refetch()}
      >
        {registration.data ? (
          <WorkspacePanel title="Current availability">
            <RecordFacts
              columns={2}
              items={[
                { label: 'Class state', value: registration.data.state },
                {
                  label: 'Registration',
                  value: registration.data.windowState || 'Closed',
                },
                {
                  label: 'Audience',
                  value: registration.data.audience || 'Not configured',
                },
                {
                  label: 'Remaining',
                  value: registration.data.remaining ?? 'Not limited',
                },
                { label: 'Occupied', value: registration.data.occupied },
                { label: 'Held', value: registration.data.held },
                {
                  label: 'Credit eligibility',
                  value: registration.data.creditEligible
                    ? 'Eligible'
                    : 'Noncredit',
                },
                {
                  label: 'Entitlement',
                  value: registration.data.entitlementRequired
                    ? 'Required'
                    : 'Not required',
                },
              ]}
            />
          </WorkspacePanel>
        ) : null}
        <WorkspaceNotice tone="attention">
          Registration is subject to the current eligibility and consent rules.
          If required consent has not been recorded, registration cannot
          proceed. Online consent collection is not yet available here.
        </WorkspaceNotice>
        {registration.data?.entitlementRequired ? (
          <WorkspaceNotice tone="attention">
            This offering requires an existing valid entitlement. If you have
            already been sponsored or paid, you can request registration. The
            server verifies your entitlement. Online checkout is not yet
            available here.
          </WorkspaceNotice>
        ) : null}
        <WorkspacePanel title="Register for this Class">
          <div className="form-stack">
            {canRepresent ? (
              <>
                <Field label="Who is attending?">
                  <Select
                    value={selectedPerson}
                    disabled={Boolean(pending || reservationId)}
                    onChange={(event) => {
                      setSelectedPerson(event.target.value);
                      resetSelection();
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
                {authorities.loading ? <p>Checking family authority…</p> : null}
                {authorities.error ? (
                  <WorkspaceNotice tone="attention">
                    Family authority could not be loaded.
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void authorities.refetch()}
                    >
                      Retry
                    </Button>
                  </WorkspaceNotice>
                ) : null}
              </>
            ) : null}
            <Field label="Participation mode">
              <Select
                value={creditMode}
                disabled={Boolean(
                  pending || reservationId || confirmed || waitlisted,
                )}
                onChange={(event) => {
                  setCreditMode(event.target.value as CreditMode);
                  resetSelection();
                }}
              >
                {registration.data?.creditEligible ? (
                  <option value="credit">Credit</option>
                ) : null}
                <option value="noncredit">Noncredit</option>
                <option value="audit">Audit</option>
              </Select>
            </Field>
            <div className="inline-actions">
              <Button
                type="button"
                onClick={() => void enroll()}
                loading={pending === 'enroll'}
                disabled={!actions.enroll}
              >
                Register now
              </Button>
              <Button
                variant="secondary"
                type="button"
                onClick={() => void holdSeat()}
                loading={pending === 'hold'}
                disabled={!actions.enroll}
              >
                Hold a seat
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void joinWaitlist()}
                loading={pending === 'waitlist'}
                disabled={!actions.waitlist}
              >
                Join waitlist
              </Button>
              {reservationId ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void claimSeat()}
                    loading={pending === 'claim'}
                    disabled={!actions.claim}
                  >
                    Claim held seat
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void releaseSeat()}
                    loading={pending === 'release'}
                    disabled={Boolean(pending)}
                  >
                    Release seat
                  </Button>
                </>
              ) : null}
            </div>
            {!selectedPerson && ownEnrollment.error ? (
              <WorkspaceNotice tone="attention">
                Existing enrollment could not be checked. Retry before
                submitting another request.
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void ownEnrollment.refetch()}
                >
                  Retry enrollment check
                </Button>
              </WorkspaceNotice>
            ) : null}
            {confirmed ? (
              <WorkspaceNotice tone="success">
                Active enrollment confirmed for this learner.
              </WorkspaceNotice>
            ) : null}
            {waitlisted && !confirmed ? (
              <WorkspaceNotice tone="info">
                A waitlist request was recorded during this visit. Promotion is
                determined by the server.
              </WorkspaceNotice>
            ) : null}
            {confirmed ? (
              <Button asChild variant="secondary">
                <Link to={selectedPerson ? '/family' : '/learning'}>
                  {selectedPerson ? 'Return to family' : 'Go to My Learning'}
                </Link>
              </Button>
            ) : null}
            {message ? (
              <WorkspaceNotice tone="success">{message}</WorkspaceNotice>
            ) : null}
            {error ? (
              <WorkspaceNotice tone="danger" announcement="assertive">
                {error}
              </WorkspaceNotice>
            ) : null}
          </div>
        </WorkspacePanel>
      </QueryState>
    </PageFrame>
  );
}
