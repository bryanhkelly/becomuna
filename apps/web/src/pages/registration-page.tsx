import { MutationNotice } from '../components/mutation-notice.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  ActionDialog,
  Button,
  Checkbox,
  Field,
  Select,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { loadRegistration } from '../lib/learner-data.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { registrationActions } from '../lib/registration-state.js';
import { useSession } from '../lib/session.js';
import { useEnrollmentApplicants } from '../lib/use-enrollment-applicants.js';
import { formatDateTime } from '../lib/format.js';

type CreditMode = 'credit' | 'noncredit' | 'audit';
type Readback =
  paths['/api/v1/classes/{classId}/registration/people/{personId}']['get']['responses'][200]['content']['application/json'];
type WaitlistEntry = Readback['waitlistEntries'][number];

function isCreditMode(value: string | null): value is CreditMode {
  return value === 'credit' || value === 'noncredit' || value === 'audit';
}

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
        <Panel title="Restore your own context">
          <Notice tone="info">
            Registration must be attributed to the signed-in person. Guardians
            can select an authorized dependent after switching to their own
            context.
          </Notice>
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
        </Panel>
      </PageFrame>
    );
  }
  return (
    <RegistrationJourney key={`${scopeKey}:${classId}`} classId={classId} />
  );
}

function RegistrationJourney({ classId }: { classId: string }) {
  const { client, context, session, headers, scopeKey } = useScopedSdk();
  const registration = useSdkQuery(
    `${scopeKey}:registration:${classId}`,
    (signal) => loadRegistration({ api: context, client }, classId, signal),
  );
  const { authorities, dependents, canRepresent, canSelect } =
    useEnrollmentApplicants();
  const [selectedPerson, setSelectedPerson] = useState('');
  const personId = selectedPerson || session?.actor.personId;
  const authorizedSelection = Boolean(personId && canSelect(personId));
  // Registration state is read back from the server for the selected person
  // (consent, placements, waitlist and held seats), so it survives reloads
  // and is shared between learners and their guardians.
  const readback = useSdkQuery(
    `${scopeKey}:registration:${classId}:${personId || ''}:${String(authorizedSelection)}`,
    async (signal) => {
      if (!personId || !authorizedSelection) return null;
      return unwrap(
        await client.GET(
          '/api/v1/classes/{classId}/registration/people/{personId}',
          { headers, signal, params: { path: { classId, personId } } },
        ),
      );
    },
  );
  const [creditMode, setCreditMode] = useState<CreditMode>('noncredit');
  const [acknowledged, setAcknowledged] = useState('');
  const [pending, setPending] = useState<string>();
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [message, setMessage] = useState<string>();
  const mutation = useSdkMutation<string>();
  const inFlight = useRef(false);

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
    data && (!data.consentDigest || (policy && data.currentConsentId)),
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

  function resetSelection() {
    setMessage(undefined);
    setAcknowledged('');
    mutation.reset();
  }

  /** One command at a time. The retry key is stable for the exact intent
   * until the server accepts it, and no further action is offered until the
   * server projection has been read back. */
  async function perform(
    action: string,
    detail: string,
    command: (idempotencyKey: string) => Promise<string>,
  ) {
    if (!ready || inFlight.current) return;
    inFlight.current = true;
    setPending(action);
    setMessage(undefined);
    try {
      await mutation.execute(command, {
        intent: JSON.stringify([action, classId, personId, detail]),
        onAccepted: (summary) => {
          setMessage(summary);
          setAcknowledged('');
          readback.setData(undefined);
        },
        refresh: [readback.refetch, registration.refetch],
      });
    } finally {
      inFlight.current = false;
      setPending(undefined);
    }
  }

  async function acceptConsent() {
    if (!personId || !policy || acknowledged !== policyKey) return;
    await perform('consent', policyKey, async (idempotencyKey) => {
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
      return `Consent decision: ${result.decision}.`;
    });
  }

  async function revokeConsent() {
    const consentId = data?.currentConsentId;
    setConfirmRevoke(false);
    if (!consentId) return;
    await perform('revoke', consentId, async (idempotencyKey) => {
      const result = unwrap(
        await client.POST(
          '/api/v1/enrollment-consents/{consentId}/revocation',
          {
            headers,
            params: { path: { consentId } },
            body: { idempotencyKey },
          },
        ),
      );
      return `Consent decision: ${result.decision}.`;
    });
  }

  async function enroll() {
    if (!personId || !actions.enroll) return;
    await perform('enroll', creditMode, async (idempotencyKey) => {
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
    await perform('hold', creditMode, async (idempotencyKey) => {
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
    await perform('waitlist', creditMode, async (idempotencyKey) => {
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
    await perform('claim', reservationId, async (idempotencyKey) => {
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
        ? 'Enrollment confirmed. The placement is shown below.'
        : `Reservation status: ${result.reservationState}.`;
    });
  }

  async function releaseSeat(reservationId: string) {
    await perform('release', reservationId, async () => {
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
          <Panel title="Current availability">
            <RecordFacts
              columns={2}
              items={[
                { label: 'Class state', value: registration.data.state },
                {
                  label: 'Registration',
                  value: currentWindow
                    ? registration.data.windowState || 'Open'
                    : 'Not open',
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
          </Panel>
        ) : null}
        {canRepresent ? (
          <Panel title="Who is attending?">
            <div className="form-stack">
              <Field label="Learner">
                <Select
                  value={selectedPerson}
                  disabled={Boolean(pending)}
                  onChange={(event) => {
                    setSelectedPerson(event.target.value);
                    setCreditMode('noncredit');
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
                <Notice tone="attention">
                  Family authority could not be loaded.
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void authorities.refetch()}
                  >
                    Retry
                  </Button>
                </Notice>
              ) : null}
            </div>
          </Panel>
        ) : null}
        {registration.data?.entitlementRequired ? (
          <Notice tone="attention">
            This offering requires an existing valid entitlement. If you have
            already been sponsored or paid, you can request registration. The
            server verifies your entitlement. Online checkout is not yet
            available here.
          </Notice>
        ) : null}
        <QueryState
          loading={
            readback.loading ? 'Checking registration records.' : undefined
          }
          error={
            readback.error instanceof Error ? readback.error.message : undefined
          }
          onRetry={() => void readback.refetch()}
        >
          {data ? (
            <>
              {policy ? (
                <Panel title="Registration consent">
                  <div className="form-stack">
                    <p>Policy version: {policy.version}</p>
                    <p className="prompt-block">{policy.text}</p>
                    {data.currentConsentId ? (
                      <>
                        <Notice tone="success">
                          Current consent is recorded for this learner.
                        </Notice>
                        <div className="inline-actions">
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={!ready}
                            loading={pending === 'revoke'}
                            onClick={() => setConfirmRevoke(true)}
                          >
                            Revoke consent
                          </Button>
                        </div>
                        <ActionDialog
                          open={confirmRevoke}
                          title="Revoke this enrollment consent?"
                          description="The revocation is persisted by the consent command. The original consent record remains in history."
                          confirmLabel="Revoke consent"
                          destructive
                          pending={pending === 'revoke'}
                          pendingLabel="Revoking"
                          onConfirm={() => void revokeConsent()}
                          onClose={() => setConfirmRevoke(false)}
                        />
                      </>
                    ) : (
                      <>
                        <label>
                          <Checkbox
                            checked={acknowledged === policyKey}
                            disabled={!ready}
                            onChange={(event) =>
                              setAcknowledged(
                                event.target.checked ? policyKey : '',
                              )
                            }
                          />{' '}
                          I have read and accept this registration policy for
                          the selected learner.
                        </label>
                        <div className="inline-actions">
                          <Button
                            type="button"
                            disabled={!ready || acknowledged !== policyKey}
                            loading={pending === 'consent'}
                            onClick={() => void acceptConsent()}
                          >
                            Record consent
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                </Panel>
              ) : data.consentDigest ? (
                <Notice tone="attention">
                  The required consent policy is unavailable. Registration is
                  blocked.
                </Notice>
              ) : null}
              <Panel title="Registration status">
                <div className="form-stack">
                  {activePlacement ? (
                    <>
                      <Notice tone="success">
                        Active enrollment confirmed for this learner (
                        {activePlacement.creditMode}).
                      </Notice>
                      <div className="inline-actions">
                        <Button asChild variant="secondary">
                          <Link to={selectedPerson ? '/family' : '/learning'}>
                            {selectedPerson
                              ? 'Return to family'
                              : 'Go to My Learning'}
                          </Link>
                        </Button>
                      </div>
                    </>
                  ) : pendingPlacement ? (
                    <Notice tone="info">
                      Enrollment is pending. This is not yet active
                      participation.
                    </Notice>
                  ) : (
                    <p>No active enrollment is recorded for this learner.</p>
                  )}
                  {data.enrollmentPlacements
                    .filter(
                      (item) =>
                        item.state !== 'active' && item.state !== 'pending',
                    )
                    .map((item) => (
                      <p key={item.classEnrollmentId}>
                        Prior placement: {item.state} ({item.creditMode})
                      </p>
                    ))}
                  {data.waitlistEntries.map((entry) => (
                    <div key={entry.waitlistId} className="form-stack">
                      <p>
                        Waitlist status: {entry.state} since{' '}
                        {formatDateTime(entry.queuedAt)}
                      </p>
                      {entry.reservations.map((reservation) => (
                        <div
                          key={reservation.reservationId}
                          className="form-stack"
                        >
                          <p>
                            Seat:{' '}
                            {reservation.state === 'held' &&
                            !reservation.unexpiredHold
                              ? 'expired hold'
                              : reservation.state}
                            {reservation.state === 'held'
                              ? ` (expires ${formatDateTime(reservation.expiresAt)})`
                              : ''}
                          </p>
                          {reservation.state === 'held' ? (
                            <div className="inline-actions">
                              {reservation.unexpiredHold &&
                              entry.windowId === currentWindow &&
                              entry.state === 'offered' ? (
                                <Button
                                  type="button"
                                  disabled={
                                    !ready ||
                                    !consentReady ||
                                    Boolean(
                                      activePlacement || pendingPlacement,
                                    ) ||
                                    !isCreditMode(entry.creditMode)
                                  }
                                  loading={pending === 'claim'}
                                  onClick={() =>
                                    void claimSeat(
                                      entry,
                                      reservation.reservationId,
                                    )
                                  }
                                >
                                  Claim held seat
                                </Button>
                              ) : null}
                              <Button
                                type="button"
                                variant="ghost"
                                disabled={!ready}
                                loading={pending === 'release'}
                                onClick={() =>
                                  void releaseSeat(reservation.reservationId)
                                }
                              >
                                Release seat
                              </Button>
                            </div>
                          ) : null}
                          {reservation.state === 'held' &&
                          !isCreditMode(entry.creditMode) ? (
                            <Notice tone="attention">
                              The original participation mode is unavailable.
                              Contact the registrar before claiming.
                            </Notice>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ))}
                  <div className="inline-actions">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={Boolean(pending)}
                      onClick={() => void readback.refetch()}
                    >
                      Refresh status
                    </Button>
                  </div>
                </div>
              </Panel>
              {!activePlacement &&
              !pendingPlacement &&
              !liveEntry &&
              currentWindow ? (
                <Panel title="Register for this Class">
                  <div className="form-stack">
                    <Field label="Participation mode">
                      <Select
                        value={creditMode}
                        disabled={!ready}
                        onChange={(event) => {
                          setCreditMode(event.target.value as CreditMode);
                          setMessage(undefined);
                          mutation.reset();
                        }}
                      >
                        {registration.data?.creditEligible ? (
                          <option value="credit">Credit</option>
                        ) : null}
                        <option value="noncredit">Noncredit</option>
                        <option value="audit">Audit</option>
                      </Select>
                    </Field>
                    {!consentReady ? (
                      <Notice tone="info">
                        Record the current consent before registering.
                      </Notice>
                    ) : null}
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
                    </div>
                  </div>
                </Panel>
              ) : null}
            </>
          ) : null}
        </QueryState>
      </QueryState>
      {message ? <Notice tone="success">{message}</Notice> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </PageFrame>
  );
}
