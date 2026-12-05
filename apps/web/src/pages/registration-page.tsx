import {
  Button,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createApi, requestId, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { loadRegistration } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import {
  enrollmentDependents,
  registrationActions,
} from '../lib/registration-state.js';
import { useSession } from '../lib/session.js';

type CreditMode = 'credit' | 'noncredit' | 'audit';
type Readback =
  paths['/api/v1/classes/{classId}/registration/people/{personId}']['get']['responses'][200]['content']['application/json'];
type WaitlistEntry = Readback['waitlistEntries'][number];

function isCreditMode(value: string | null): value is CreditMode {
  return value === 'credit' || value === 'noncredit' || value === 'audit';
}

export function RegistrationPage() {
  const { classId = '' } = useParams();
  const { scopeKey } = useSession();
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
  const readback = useSdkQuery(
    `${scopeKey}:registration:${classId}:${personId || ''}:${authorizedSelection}`,
    async (signal) => {
      if (!personId || !authorizedSelection) return null;
      return unwrap(
        await client.GET(
          '/api/v1/classes/{classId}/registration/people/{personId}',
          {
            headers,
            signal,
            params: { path: { classId, personId } },
          },
        ),
      );
    },
  );
  const [creditMode, setCreditMode] = useState<CreditMode>('noncredit');
  const [acknowledged, setAcknowledged] = useState('');
  const [pending, setPending] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();
  const inFlight = useRef(false);
  const replayKeys = useRef(new Map<string, string>());

  const data = readback.data;
  const currentWindow = data?.windowId;
  const policy =
    data?.consentVersion && data.consentText && data.consentDigest
      ? {
          version: data.consentVersion,
          text: data.consentText,
          digest: data.consentDigest,
        }
      : null;
  const policyKey = JSON.stringify([
    personId,
    currentWindow,
    policy?.version,
    policy?.digest,
  ]);
  const consentReady = Boolean(
    data &&
    (!data.consentDigest || (policy && data.currentConsentId)),
  );
  const activePlacement = data?.enrollmentPlacements.find(
    (item) => item.state === 'active',
  );
  const pendingPlacement = data?.enrollmentPlacements.find(
    (item) => item.state === 'pending',
  );
  const liveEntry = data?.waitlistEntries.find(
    (item) =>
      item.windowId === currentWindow &&
      (item.state === 'waiting' || item.state === 'offered'),
  );
  const ready = Boolean(
    session &&
    authorizedSelection &&
    data &&
    !registration.loading &&
    !registration.error &&
    !readback.loading &&
    !readback.error &&
    !pending,
  );
  const actions = registrationActions({
    ready:
      ready &&
      consentReady &&
      !activePlacement &&
      !pendingPlacement &&
      !liveEntry &&
      (creditMode !== 'credit' || Boolean(registration.data?.creditEligible)),
    windowState: currentWindow ? registration.data?.windowState : 'closed',
    remaining: registration.data?.remaining,
    reservationId: undefined,
  });

  function intentKey(action: string, detail: string) {
    return JSON.stringify([action, classId, personId, detail]);
  }

  async function run(
    action: string,
    detail: string,
    execute: (idempotencyKey: string) => Promise<string>,
  ) {
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setPending(action);
    setError(undefined);
    setMessage(undefined);
    const key = intentKey(action, detail);
    let idempotencyKey = replayKeys.current.get(key);
    if (!idempotencyKey) {
      idempotencyKey = requestId();
      replayKeys.current.set(key, idempotencyKey);
    }
    try {
      setMessage(await execute(idempotencyKey));
      replayKeys.current.delete(key);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'The registration request could not be completed.',
      );
    } finally {
      // Do not allow another action until the server projection has refreshed.
      readback.setData(undefined);
      await Promise.all([readback.refetch(), registration.refetch()]);
      inFlight.current = false;
      setPending(undefined);
    }
  }

  async function acceptConsent() {
    if (!personId || !policy || acknowledged !== policyKey) return;
    await run('consent', policyKey, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/enrollment-consents', {
          headers,
          body: {
            personId,
            classId,
            consentVersion: policy.version,
            consentDigest: policy.digest,
            acceptedConsent: true,
            idempotencyKey,
          },
        }),
      );
      setAcknowledged('');
      return `Consent decision: ${result.decision}.`;
    });
  }

  async function revokeConsent() {
    const consentId = data?.currentConsentId;
    if (!consentId || !window.confirm('Revoke this enrollment consent?'))
      return;
    await run('revoke', consentId, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/enrollment-consents/{consentId}/revocation', {
          headers,
          params: { path: { consentId } },
          body: { idempotencyKey },
        }),
      );
      setAcknowledged('');
      return `Consent decision: ${result.decision}.`;
    });
  }

  async function enroll() {
    if (!personId || !actions.enroll) return;
    await run('enroll', creditMode, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/class-enrollments', {
          headers,
          body: { personId, classId, creditMode, idempotencyKey },
        }),
      );
      return `Enrollment status: ${result.state}.`;
    });
  }

  async function holdSeat() {
    if (!personId || !actions.enroll) return;
    await run('hold', creditMode, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations', {
          headers,
          body: { personId, classId, creditMode, idempotencyKey },
        }),
      );
      return `Seat reservation status: ${result.state}.`;
    });
  }

  async function joinWaitlist() {
    if (!personId || !actions.waitlist) return;
    await run('waitlist', creditMode, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/waitlist-entries', {
          headers,
          body: { personId, classId, creditMode, idempotencyKey },
        }),
      );
      return `Waitlist status: ${result.state}.`;
    });
  }

  async function claimSeat(entry: WaitlistEntry, reservationId: string) {
    const mode = entry.creditMode;
    if (!personId || !isCreditMode(mode) || !consentReady) return;
    if (
      entry.windowId !== currentWindow ||
      entry.state !== 'offered' ||
      !entry.reservations.some(
        (item) => item.reservationId === reservationId && item.unexpiredHold,
      ) ||
      activePlacement ||
      pendingPlacement
    )
      return;
    await run('claim', reservationId, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations/{reservationId}/claim', {
          headers,
          params: { path: { reservationId } },
          body: {
            personId,
            creditMode: mode,
            ...(entry.admissionOfferId
              ? { admissionOfferId: entry.admissionOfferId }
              : {}),
            ...(entry.repeatAuthorizationId
              ? { repeatAuthorizationId: entry.repeatAuthorizationId }
              : {}),
            idempotencyKey,
          },
        }),
      );
      return result.reservationState === 'consumed'
        ? 'Enrollment confirmed. Your placement will appear below.'
        : `Reservation status: ${result.reservationState}.`;
    });
  }

  async function releaseSeat(reservationId: string) {
    await run('release', reservationId, async () => {
      const result = unwrap(
        await client.POST('/api/v1/seat-reservations/{reservationId}/release', {
          headers,
          params: { path: { reservationId } },
        }),
      );
      return `Reservation status: ${result.state}.`;
    });
  }

  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        eyebrow="Class registration"
        title={registration.data?.title || 'Check registration'}
        subtitle="Choose who is attending, review requirements, and confirm participation."
        actions={
          <Button asChild variant="secondary">
            <Link to="/discover">Back to discovery</Link>
          </Button>
        }
      />
      <QueryState
        loading={
          registration.loading ? 'Loading Class availability.' : undefined
        }
        error={
          registration.error instanceof Error
            ? registration.error.message
            : undefined
        }
        onRetry={() => void registration.refetch()}
      >
        {registration.data ? (
          <WorkspacePanel title="Class availability">
            <RecordFacts
              columns={2}
              items={[
                { label: 'Registration', value: currentWindow ? 'Open' : 'Not open' },
                { label: 'Audience', value: registration.data.audience || 'Not configured' },
                { label: 'Seats remaining', value: registration.data.remaining ?? 'Not limited' },
                { label: 'Credit eligibility', value: registration.data.creditEligible ? 'Eligible' : 'Noncredit' },
              ]}
            />
          </WorkspacePanel>
        ) : null}
        {canRepresent ? (
          <WorkspacePanel title="Who is attending?">
            <label>
              Learner
              <select
                value={selectedPerson}
                disabled={Boolean(pending)}
                onChange={(event) => {
                  setSelectedPerson(event.target.value);
                  setCreditMode('noncredit');
                  setAcknowledged('');
                  setMessage(undefined);
                  setError(undefined);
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
          </WorkspacePanel>
        ) : null}
        <QueryState
          loading={readback.loading ? 'Checking registration records.' : undefined}
          error={readback.error instanceof Error ? readback.error.message : undefined}
          onRetry={() => void readback.refetch()}
        >
          {data ? (
            <>
              {policy ? (
                <WorkspacePanel title="Registration consent">
                  <p>Policy version: {policy.version}</p>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{policy.text}</p>
                  {data.currentConsentId ? (
                    <>
                      <WorkspaceNotice tone="success">
                        Current consent is recorded for this learner.
                      </WorkspaceNotice>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!ready}
                        loading={pending === 'revoke'}
                        onClick={() => void revokeConsent()}
                      >
                        Revoke consent
                      </Button>
                    </>
                  ) : (
                    <div className="form-stack">
                      <label>
                        <input
                          type="checkbox"
                          checked={acknowledged === policyKey}
                          disabled={!ready}
                          onChange={(event) =>
                            setAcknowledged(event.target.checked ? policyKey : '')
                          }
                        />
                        I have read and accept this registration policy for the selected learner.
                      </label>
                      <Button
                        type="button"
                        disabled={!ready || acknowledged !== policyKey}
                        loading={pending === 'consent'}
                        onClick={() => void acceptConsent()}
                      >
                        Record consent
                      </Button>
                    </div>
                  )}
                </WorkspacePanel>
              ) : data.consentDigest ? (
                <WorkspaceNotice tone="attention">
                  The required consent policy is unavailable. Registration is blocked.
                </WorkspaceNotice>
              ) : null}
              {registration.data?.entitlementRequired ? (
                <WorkspaceNotice tone="attention">
                  This offering requires a valid entitlement. Existing sponsorship or payment can be verified by the server. Online checkout is not yet available here.
                </WorkspaceNotice>
              ) : null}
              <WorkspacePanel title="Registration status">
                {activePlacement ? (
                  <>
                    <WorkspaceNotice tone="success">
                      Active enrollment confirmed ({activePlacement.creditMode}).
                    </WorkspaceNotice>
                    <Button asChild variant="secondary">
                      <Link to={selectedPerson ? '/family' : '/learning'}>
                        {selectedPerson ? 'Return to family' : 'Go to My Learning'}
                      </Link>
                    </Button>
                  </>
                ) : pendingPlacement ? (
                  <WorkspaceNotice tone="info">
                    Enrollment is pending. This is not yet active participation.
                  </WorkspaceNotice>
                ) : (
                  <p>No active enrollment is recorded for this learner.</p>
                )}
                {data.enrollmentPlacements
                  .filter((item) => item.state !== 'active' && item.state !== 'pending')
                  .map((item) => (
                    <p key={item.classEnrollmentId}>
                      Prior placement: {item.state} ({item.creditMode})
                    </p>
                  ))}
                {data.waitlistEntries.map((entry) => (
                  <div key={entry.waitlistId} className="form-stack">
                    <p>Waitlist status: {entry.state} — {new Date(entry.queuedAt).toLocaleString()}</p>
                    {entry.reservations.map((reservation) => (
                      <div key={reservation.reservationId} className="form-stack">
                        <p>
                          Seat: {reservation.state === 'held' && !reservation.unexpiredHold ? 'expired hold' : reservation.state}
                          {reservation.state === 'held'
                            ? ` (expires ${new Date(reservation.expiresAt).toLocaleString()})`
                            : ''}
                        </p>
                        {reservation.state === 'held' ? (
                          <div className="inline-actions">
                            {reservation.unexpiredHold && entry.windowId === currentWindow && entry.state === 'offered' ? (
                              <Button
                                type="button"
                                disabled={!ready || !consentReady || Boolean(activePlacement || pendingPlacement) || !isCreditMode(entry.creditMode)}
                                loading={pending === 'claim'}
                                onClick={() => void claimSeat(entry, reservation.reservationId)}
                              >
                                Claim seat
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={!ready}
                              loading={pending === 'release'}
                              onClick={() => void releaseSeat(reservation.reservationId)}
                            >
                              Release seat
                            </Button>
                            {!isCreditMode(entry.creditMode) ? (
                              <p>Original participation mode is unavailable. Contact the registrar before claiming.</p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ))}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={Boolean(pending)}
                  onClick={() => void readback.refetch()}
                >
                  Refresh status
                </Button>
              </WorkspacePanel>
              {!activePlacement && !pendingPlacement && !liveEntry && currentWindow ? (
                <WorkspacePanel title="Register for this Class">
                  <div className="form-stack">
                    <label>
                      Participation mode
                      <select
                        value={creditMode}
                        disabled={!ready}
                        onChange={(event) => setCreditMode(event.target.value as CreditMode)}
                      >
                        {registration.data?.creditEligible ? <option value="credit">Credit</option> : null}
                        <option value="noncredit">Noncredit</option>
                        <option value="audit">Audit</option>
                      </select>
                    </label>
                    <div className="inline-actions">
                      <Button type="button" disabled={!actions.enroll} loading={pending === 'enroll'} onClick={() => void enroll()}>
                        Register now
                      </Button>
                      <Button type="button" variant="secondary" disabled={!actions.enroll} loading={pending === 'hold'} onClick={() => void holdSeat()}>
                        Hold a seat
                      </Button>
                      <Button type="button" variant="secondary" disabled={!actions.waitlist} loading={pending === 'waitlist'} onClick={() => void joinWaitlist()}>
                        Join waitlist
                      </Button>
                    </div>
                  </div>
                </WorkspacePanel>
              ) : null}
            </>
          ) : null}
        </QueryState>
        {message ? <WorkspaceNotice tone="success">{message}</WorkspaceNotice> : null}
        {error ? (
          <WorkspaceNotice tone="danger" announcement="assertive">{error}</WorkspaceNotice>
        ) : null}
      </QueryState>
    </PageFrame>
  );
}
