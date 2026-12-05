import {
  Button,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { loadRegistration } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type CreditMode = 'credit' | 'noncredit' | 'audit';

export function RegistrationPage() {
  const { classId = '' } = useParams();
  const { scopeKey } = useSession();
  return <RegistrationJourney key={`${scopeKey}:${classId}`} classId={classId} />;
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
      const result = unwrap(
        await client.GET('/api/v1/guardian-authorities', {
          headers: organizationHeaders,
          signal,
          params: { query: { limit: 100 } },
        }),
      );
      return result.items;
    },
  );
  const [selectedPerson, setSelectedPerson] = useState('');
  const now = Date.now();
  const dependents = Array.from(
    new Map(
      (authorities.data || [])
        .filter(
          (item) =>
            item.scope['enrollment'] === true &&
            (!item.validFrom || Date.parse(item.validFrom) <= now) &&
            (!item.validTo || Date.parse(item.validTo) > now),
        )
        .map((item) => [item.personId, item] as const),
    ).values(),
  );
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
  const [confirmed, setConfirmed] = useState(false);
  const [waitlisted, setWaitlisted] = useState(false);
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
    setConfirmed(false);
    setWaitlisted(false);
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
      setConfirmed(result.state === 'active');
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
      setReservationId(result.reservationId);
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
      setWaitlisted(true);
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
      setConfirmed(true);
      setMessage(`Registration confirmed (${result.creditMode}).`);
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

  const open = registration.data?.windowState === 'open';
  const ready = Boolean(
    session &&
      authorizedSelection &&
      !registration.loading &&
      !registration.error &&
      !pending &&
      !confirmed &&
      !waitlisted &&
      !registration.data?.entitlementRequired &&
      (creditMode !== 'credit' || registration.data?.creditEligible),
  );
  const canHold =
    ready && open && registration.data?.remaining !== 0 && !reservationId;
  const full =
    ready && open && registration.data?.remaining === 0 && !reservationId;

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
          Exact consent version and digest are not exposed by the accepted
          registration projection. This page therefore does not collect or
          fabricate consent. If an authorized consent already exists, the API
          rechecks it when the seat is claimed; otherwise the claim is rejected
          with the canonical reason.
        </WorkspaceNotice>
        {registration.data?.entitlementRequired ? (
          <WorkspaceNotice tone="attention">
            This offering requires payment or entitlement handling owned by
            APP-07. No payment, entitlement, or enrollment is simulated here.
          </WorkspaceNotice>
        ) : null}
        <WorkspacePanel title="Register for this Class">
          <div className="form-stack">
            {canRepresent ? (
              <>
                <label>
                  Who is attending?
                  <select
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
                  </select>
                </label>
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
            <label>
              Participation mode
              <select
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
              </select>
            </label>
            <div className="inline-actions">
              <Button
                type="button"
                onClick={() => void enroll()}
                loading={pending === 'enroll'}
                disabled={!canHold}
              >
                Register now
              </Button>
              <Button
                variant="secondary"
                type="button"
                onClick={() => void holdSeat()}
                loading={pending === 'hold'}
                disabled={!canHold}
              >
                Hold a seat
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void joinWaitlist()}
                loading={pending === 'waitlist'}
                disabled={!full}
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
                    disabled={!ready}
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
